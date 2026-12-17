/** What a `GET` answers, so the viewer can tell the endpoint from a static host's fallback page. Node-free, so the viewer can import it. */
export interface ChatProbe {
  endpoint: "archidocs/chat";
  provider: string;
  model: string;
}
