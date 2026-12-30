import { Effect, Option, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

export class DeliveryError extends Schema.TaggedError<DeliveryError>()("DeliveryError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

export interface Finding {
  readonly level: "fail" | "warn";
  readonly message: string;
}

export const fail = (message: string): Finding => ({ level: "fail", message });
export const warn = (message: string): Finding => ({ level: "warn", message });

const timeout = "20 seconds";

/** Sends a request and returns its status, headers and body. Network errors and timeouts become a DeliveryError. */
export const send = (request: HttpClientRequest.HttpClientRequest) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const response = yield* client.execute(request);
    const body = yield* response.text;

    return { status: response.status, headers: response.headers, body };
  }).pipe(
    Effect.timeout(timeout),
    Effect.mapError(
      (cause) => new DeliveryError({ message: request.url + " is unreachable: " + cause.message, cause }),
    ),
  );

/** Fetches a URL that must answer 2xx, then decodes its JSON body. */
export const getJson = <S extends Schema.Top>(
  request: HttpClientRequest.HttpClientRequest,
  schema: S & Schema.Codec<S["Type"], unknown>,
) =>
  Effect.gen(function* () {
    const response = yield* send(request);

    if (response.status < 200 || response.status >= 300) {
      return yield* new DeliveryError({ message: request.url + " returned " + response.status });
    }

    return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(response.body).pipe(
      Effect.mapError(
        (cause) => new DeliveryError({ message: request.url + " returned unexpected JSON: " + cause.message, cause }),
      ),
    );
  });

export const github = (url: string, token: Option.Option<Redacted.Redacted>) =>
  HttpClientRequest.get(url).pipe(HttpClientRequest.setHeader("accept", "application/vnd.github+json"), (request) =>
    Option.match(token, {
      onNone: () => request,
      onSome: (value) => HttpClientRequest.bearerToken(request, Redacted.value(value)),
    }),
  );
