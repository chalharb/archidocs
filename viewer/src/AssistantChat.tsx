import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Place } from "../../src/place/index.ts";
import { Markdown } from "./markdown.tsx";
import { placeLinks, type PlaceLinks } from "./place-links.ts";
import type { Workspace } from "./workspace.ts";

/**
 * The tab's one conversation. It lives here, outside any component, so it survives a move of Place, a swap between
 * a Structural and a Dynamic View, and closing the drawer; a reload drops it. A question names the Revision on
 * screen when it is sent (`at`), so the transport carries nothing else.
 */
const chat = new Chat<UIMessage>({ transport: new DefaultChatTransport({ api: "./chat" }) });

const textOf = (message: UIMessage) => message.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");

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

/** An answer, as the viewer's Markdown. Item ids in it become links to their Places here. */
function Answer({ text, places }: { text: string; places: PlaceLinks }) {
  return (
    <div className="arc-markdown arc-assistant-answer">
      <Markdown source={text} shift={2} places={places} />
    </div>
  );
}

/** `at` is the Revision on screen, as the URL names it; none for the latest. The default export, so it loads lazily. */
export default function AssistantChat({ at, workspace, place }: { at: string | undefined; workspace: Workspace; place: Place }) {
  const places = useMemo(() => placeLinks(workspace, place), [workspace, place]);
  const { messages, sendMessage, regenerate, stop, status, error, clearError } = useChat({ chat });
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const answers = useRef<HTMLOListElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const last = messages.at(-1);
  // A screen reader hears an answer once, whole, not token by token: this region stays empty while it streams.
  const heard = useRef<HTMLDivElement>(null);
  const before = useRef(status);
  useEffect(() => {
    if (status === "submitted") heard.current!.textContent = "";
    else if (status === "ready" && (before.current === "streaming" || before.current === "submitted")) heard.current!.textContent = [...answers.current!.querySelectorAll(".arc-assistant-answer")].at(-1)?.textContent ?? "";
    before.current = status;
  }, [status]);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const list = answers.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, status]);

  const send = () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    clearError();
    void sendMessage({ text }, { body: { at } });
  };

  return (
    <>
      <ol ref={answers} className="arc-assistant-log" tabIndex={0} aria-label="Conversation">
        {messages.length === 0 && <li className="arc-assistant-hint">Ask about the Model: who owns something, what depends on it, which ADRs touch it, what changed.</li>}
        {messages.map((message, i) => {
          const text = textOf(message);
          const streaming = busy && i === messages.length - 1 && message.role === "assistant";
          return (
            <li key={message.id} className={`arc-assistant-${message.role}`} aria-busy={streaming}>
              <span className="arc-assistant-who">{message.role === "user" ? "You" : "Assistant"}</span>
              {message.role === "user" ? <p>{text}</p> : text && <Answer text={text} places={places} />}
            </li>
          );
        })}
        {busy && !(last?.role === "assistant" && textOf(last)) && <li className="arc-assistant-working">Reading the Model…</li>}
      </ol>
      <div ref={heard} role="status" className="arc-visually-hidden" />
      {error && (
        <div className="arc-assistant-error" role="alert">
          <p>{reason(error)}</p>
          <button type="button" className="arc-tool" onClick={() => void regenerate({ body: { at } })}>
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
        <button type="submit" className="arc-tool" disabled={!busy && !draft.trim()}>
          {busy ? "Stop" : "Send"}
        </button>
      </form>
    </>
  );
}
