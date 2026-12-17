/**
 * `response` to `request`, calling `finish` once its body is read to the end, fails or is cancelled, or the request aborts;
 * at once when it has no body.
 */
export function whenDone(request: Request, response: Response, finish: () => void): Response {
  if (!response.body) {
    finish();
    return response;
  }
  const reader = response.body.getReader();
  // In Node, a Request that is garbage collected stops passing on its client's abort, and once the handler returns nothing
  // else holds it. `end` does, until the response is done.
  const end = () => {
    request.signal.removeEventListener("abort", stop);
    finish();
  };
  const stop = () => {
    end();
    reader.cancel(request.signal.reason).catch(() => {});
  };
  request.signal.addEventListener("abort", stop);
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          end();
          controller.close();
        } else controller.enqueue(value);
      } catch (error) {
        end();
        controller.error(error);
      }
    },
    cancel(reason) {
      end();
      return reader.cancel(reason);
    },
  });
  return new Response(body, response);
}
