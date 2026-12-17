import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChatMetadata } from "../../src/chat/probe.ts";
import type { Place } from "../../src/place/index.ts";
import { Markdown } from "./markdown.tsx";
import { placeLinks, type PlaceLinks } from "./place-links.ts";
import type { Workspace } from "./workspace.ts";

type Message = UIMessage<ChatMetadata>;

/** What the endpoint needs of the conversation: the text. Tool results would grow the body with each question, and crowd out earlier turns. */
const textOnly = (messages: Message[]) =>
  messages
    .map(({ id, role, parts }) => ({ id, role, parts: parts.flatMap((part) => (part.type === "text" && part.text ? [{ type: part.type, text: part.text }] : [])) }))
    .filter(({ parts }) => parts.length > 0);

/**
 * The tab's one conversation. It lives here, outside any component, so it survives a move of Place, a swap between
 * a Structural and a Dynamic View, and closing the drawer; a reload drops it. A question names the Revision on
 * screen when it is sent (`at`), so the transport carries nothing else.
 */
const chat = new Chat<Message>({
  transport: new DefaultChatTransport({ api: "./chat", prepareSendMessagesRequest: ({ messages, body }) => ({ body: { ...body, messages: textOnly(messages) } }) }),
});

const textOf = (message: Message) => message.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");

const callsOf = (message: Message) => message.parts.filter((part): part is DynamicToolUIPart => part.type === "dynamic-tool");

/** `get_element` as "Get element": the browser gets only the tool's name. */
const label = (name: string) => {
  const words = name.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The arguments in short: `key: value` pairs, the model's own text. */
const argsOf = (input: unknown) =>
  input && typeof input === "object"
    ? Object.entries(input).map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`).join(", ")
    : "";

/** A call that is not finished while nothing streams was cut off (Stop, or a failed stream): it must not look as if it still runs. */
function callState(call: DynamicToolUIPart, live: boolean) {
  if (call.state === "output-available") return { name: "done", glyph: "✓", text: "Done" };
  if (call.state === "output-error" || call.state === "output-denied") return { name: "failed", glyph: "✕", text: "Failed" };
  return live ? { name: "running", glyph: "…", text: "Running" } : { name: "stopped", glyph: "–", text: "Stopped" };
}

/** The Assistant's tool calls, in the order it made them. Plain text only: the arguments are the model's. */
function Calls({ calls, live }: { calls: DynamicToolUIPart[]; live: boolean }) {
  return (
    <ul className="arc-assistant-calls" aria-label="Tool calls">
      {calls.map((call) => {
        const state = callState(call, live);
        const args = argsOf(call.input);
        return (
          <li key={call.toolCallId} className={`arc-assistant-call arc-call-${state.name}`}>
            <span className="arc-call-state">
              <span aria-hidden="true">{state.glyph}</span> {state.text}
            </span>
            <span className="arc-call-name">{label(call.toolName)}</span>
            {args && <span className="arc-call-args">{args}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** The endpoint's own message when it refused the question (`{ error }` in the body), else the error's. */
function reason(error: Error): string {
  try {
    const { error: said } = JSON.parse(error.message) as { error?: unknown };
    if (typeof said === "string") return said;
  } catch {
    // Not JSON: a network failure or a provider's message, shown as it is.
  }
  return error.message;
}

/** Why a finished answer is not whole, or undefined when it is, or when nothing says: the reader stopped it, or the endpoint is older than the metadata. */
function shortfall(message: Message): string | undefined {
  const finishReason = message.metadata?.finishReason;
  if (finishReason === undefined) return undefined;
  if (!textOf(message).trim()) return "The Assistant stopped before it wrote an answer. Try again, or ask a narrower question.";
  if (finishReason === "length" || finishReason === "tool-calls") return "This answer was cut short: it reached a limit this site sets. Try again, or ask a narrower question.";
  return undefined;
}

/** An answer, as the viewer's Markdown. Item ids in it become links to their Places here. Memoized: the conversation renders again on each token and key press. */
const Answer = memo(function Answer({ text, places }: { text: string; places: PlaceLinks }) {
  return (
    <div className="arc-markdown arc-assistant-answer">
      <Markdown source={text} shift={2} places={places} />
    </div>
  );
});

/** `at` is the Revision on screen, as the URL names it; none for the latest. The default export, so it loads lazily. */
export default function AssistantChat({ at, workspace, place }: { at: string | undefined; workspace: Workspace; place: Place }) {
  const places = useMemo(() => placeLinks(workspace, place), [workspace, place]);
  const { messages, sendMessage, regenerate, stop, status, error, clearError } = useChat({ chat });
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const answers = useRef<HTMLOListElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const last = messages.at(-1);
  const problem = error ? reason(error) : !busy && last?.role === "assistant" ? shortfall(last) : undefined;
  // A screen reader hears an answer once, whole, not token by token: this region stays empty while it streams.
  const heard = useRef<HTMLDivElement>(null);
  const before = useRef(status);
  useEffect(() => {
    if (status === "submitted") heard.current!.textContent = "";
    else if (status === "ready" && (before.current === "streaming" || before.current === "submitted")) heard.current!.textContent = answers.current!.querySelector(":scope > :last-child .arc-assistant-answer")?.textContent ?? "";
    before.current = status;
  }, [status]);

  useEffect(() => input.current?.focus(), []);
  // Whether the reader is at the end of the conversation, so it follows the answer; scrolled up, it stays where they read.
  const following = useRef(true);
  // Before paint, so the scroll event it causes can't be read as the reader leaving a list that has grown since.
  useLayoutEffect(() => {
    const list = answers.current!;
    if (following.current) list.scrollTop = list.scrollHeight;
  }, [messages, status]);

  const send = () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    following.current = true;
    clearError();
    void sendMessage({ text }, { body: { at } });
  };

  return (
    <>
      <ol
        ref={answers}
        className="arc-assistant-log"
        tabIndex={0}
        aria-label="Conversation"
        onScroll={({ currentTarget: list }) => (following.current = list.scrollHeight - list.scrollTop - list.clientHeight < 8)}
      >
        {messages.length === 0 && <li className="arc-assistant-hint">Ask about the Model: who owns something, what depends on it, which ADRs touch it, what changed.</li>}
        {messages.map((message, i) => {
          const text = textOf(message);
          const calls = callsOf(message);
          const streaming = busy && i === messages.length - 1 && message.role === "assistant";
          return (
            <li key={message.id} className={`arc-assistant-${message.role}`} aria-busy={streaming}>
              <span className="arc-assistant-who">{message.role === "user" ? "You" : "Assistant"}</span>
              {message.role === "user" ? <p>{text}</p> : (
                <>
                  {calls.length > 0 && <Calls calls={calls} live={streaming} />}
                  {text && <Answer text={text} places={places} />}
                </>
              )}
            </li>
          );
        })}
        {busy && !(last?.role === "assistant" && (textOf(last) || callsOf(last).some((call) => callState(call, true).name === "running"))) && <li className="arc-assistant-working">Reading the Model…</li>}
      </ol>
      <div ref={heard} role="status" className="arc-visually-hidden" />
      {problem && (
        <div className="arc-assistant-error" role="alert">
          <p>{problem}</p>
          <button
            type="button"
            className="arc-tool"
            onClick={() => {
              // This button goes away with the problem, and would take the focus with it.
              input.current?.focus();
              void regenerate({ body: { at } });
            }}
          >
            Retry
          </button>
        </div>
      )}
      <form
        className="arc-assistant-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) stop();
          else send();
        }}
      >
        <textarea
          ref={input}
          aria-label="Question"
          rows={2}
          value={draft}
          placeholder="Ask about this Workspace"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button type="submit" className="arc-tool" aria-disabled={!busy && !draft.trim()}>
          {busy ? "Stop" : "Send"}
        </button>
      </form>
    </>
  );
}
