import { Effect, Option, Redacted, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import { DeliveryError, fail, getJson, send, type Finding } from "./http";

const protocolVersion = "2025-06-18";
const ResourceMetadata = Schema.Struct({
  resource: Schema.String,
  authorization_servers: Schema.NonEmptyArray(Schema.String),
});
const AuthorizationServer = Schema.Struct({
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  registration_endpoint: Schema.optionalKey(Schema.String),
  client_id_metadata_document_supported: Schema.optionalKey(Schema.Boolean),
});
const ToolList = Schema.Struct({
  result: Schema.Struct({ tools: Schema.Array(Schema.Struct({ name: Schema.String })) }),
});
const decodeToolList = Schema.decodeUnknownEffect(Schema.fromJsonString(ToolList));

export interface ProbeReport {
  readonly url: string;
  readonly signIn: boolean;
  /** Tools listed with the consumer API key. Null when no key is configured or sign-in already failed. */
  readonly tools: number | null;
  readonly findings: readonly Finding[];
}

const rpc = (url: string, body: Record<string, unknown>, headers: Record<string, string>) =>
  HttpClientRequest.post(url).pipe(
    HttpClientRequest.setHeaders({
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": protocolVersion,
      ...headers,
    }),
    HttpClientRequest.bodyJsonUnsafe({ jsonrpc: "2.0", ...body }),
  );

const initialize = {
  id: 1,
  method: "initialize",
  params: { protocolVersion, capabilities: {}, clientInfo: { name: "composio-delivery-check", version: "1" } },
};

const describe = (url: string, status: number) =>
  status >= 500 ? `${url} answered with server error ${status}` : `${url} answered ${status}`;

/** Checks that an unauthenticated client can find where to sign in, as MCP clients do before the OAuth flow. */
const checkSignIn = (url: string) =>
  Effect.gen(function* () {
    const response = yield* send(rpc(url, initialize, {}));

    if (response.status !== 401) {
      return yield* new DeliveryError({
        message: describe(url, response.status) + " to an unauthenticated request, expected 401",
      });
    }

    const challenge = response.headers["www-authenticate"] ?? "";
    const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];

    if (!metadataUrl) {
      return yield* new DeliveryError({ message: url + " sent no resource_metadata in WWW-Authenticate" });
    }

    const metadata = yield* getJson(HttpClientRequest.get(metadataUrl), ResourceMetadata);

    if (metadata.resource !== url) {
      return yield* new DeliveryError({ message: `${metadataUrl} describes ${metadata.resource}, not ${url}` });
    }

    const issuer = metadata.authorization_servers[0].replace(/\/$/, "");
    const server = yield* getJson(
      HttpClientRequest.get(issuer + "/.well-known/oauth-authorization-server"),
      AuthorizationServer,
    );

    if (server.registration_endpoint === undefined && server.client_id_metadata_document_supported !== true) {
      return yield* new DeliveryError({ message: issuer + " offers no way for a new MCP client to register" });
    }
  });

/** Extracts the JSON-RPC message from a JSON body or from the data line of a server-sent event. */
const rpcMessage = (body: string) => {
  const event = body.split(/\r?\n/).find((line) => line.startsWith("data:"));

  return event === undefined ? body : event.slice("data:".length).trim();
};

const listTools = (url: string, key: Redacted.Redacted) =>
  Effect.gen(function* () {
    const auth = { "x-consumer-api-key": Redacted.value(key) };
    const opened = yield* send(rpc(url, initialize, auth));

    if (opened.status !== 200) {
      return yield* new DeliveryError({
        message: describe(url, opened.status) + " to an initialize request with the API key",
      });
    }

    const session = opened.headers["mcp-session-id"];
    const headers = session === undefined ? auth : { ...auth, "mcp-session-id": session };

    yield* send(rpc(url, { method: "notifications/initialized" }, headers));

    const listed = yield* send(rpc(url, { id: 2, method: "tools/list", params: {} }, headers));

    if (session !== undefined) {
      yield* send(HttpClientRequest.delete(url).pipe(HttpClientRequest.setHeaders(headers))).pipe(Effect.ignore);
    }

    if (listed.status !== 200) {
      return yield* new DeliveryError({ message: describe(url, listed.status) + " to tools/list" });
    }

    const { result } = yield* decodeToolList(rpcMessage(listed.body)).pipe(
      Effect.mapError((cause) => new DeliveryError({ message: url + " sent an invalid tools/list reply", cause })),
    );

    if (result.tools.length === 0) return yield* new DeliveryError({ message: url + " listed no tools" });

    return result.tools.length;
  });

export const probeMcp = (url: string, key: Option.Option<Redacted.Redacted>) =>
  Effect.gen(function* () {
    const signIn = yield* checkSignIn(url).pipe(
      Effect.as(Option.none<Finding>()),
      Effect.catchTag("DeliveryError", (error) => Effect.succeed(Option.some(fail(error.message)))),
    );

    if (Option.isSome(signIn))
      return { url, signIn: false, tools: null, findings: [signIn.value] } satisfies ProbeReport;

    if (Option.isNone(key)) return { url, signIn: true, tools: null, findings: [] } satisfies ProbeReport;

    return yield* listTools(url, key.value).pipe(
      Effect.map((tools): ProbeReport => ({ url, signIn: true, tools, findings: [] })),
      Effect.catchTag("DeliveryError", (error) =>
        Effect.succeed<ProbeReport>({ url, signIn: true, tools: null, findings: [fail(error.message)] }),
      ),
    );
  });
