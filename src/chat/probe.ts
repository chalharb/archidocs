/** What a `GET` answers, so the viewer can tell the endpoint from a static host's fallback page. Node-free, so the viewer can import it. */
export interface ChatProbe {
  endpoint: "archidocs/chat";
  provider: string;
  model: string;
}

/** The metadata on an answer's message, so the viewer can tell one that a cap ended. */
export interface ChatMetadata {
  /** The AI SDK's reason the last model call ended. `length` and `tool-calls` mean that a cap cut the answer. */
  finishReason: string;
}
