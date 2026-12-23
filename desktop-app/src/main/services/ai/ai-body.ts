import {
  HttpRequestError,
  readJsonLimited,
  readTextLimited,
} from "../core/http.service";

/**
 * Reading what an AI server sends. The address can be the user's own server,
 * so the server must not decide how much memory the app fills. Real answers
 * are a few hundred kilobytes, the longest model lists a few megabytes.
 */
export const AI_BODY_MAX_BYTES = 16 * 1024 * 1024;

/** A whole streamed answer, with the overhead of one event per token. */
export const AI_STREAM_MAX_BYTES = 128 * 1024 * 1024;

export const aiText = (response: Response): Promise<string> =>
  readTextLimited(response, AI_BODY_MAX_BYTES);

export const aiJson = (response: Response): Promise<unknown> =>
  readJsonLimited(response, AI_BODY_MAX_BYTES);

/** Counts the bytes of a stream; throws once there are more than allowed. */
export function streamLimit(
  maxBytes: number = AI_STREAM_MAX_BYTES,
): (chunk: Uint8Array) => void {
  let size = 0;
  return (chunk) => {
    size += chunk.byteLength;
    if (size > maxBytes)
      throw new HttpRequestError(`Response too large (over ${maxBytes} bytes)`);
  };
}
