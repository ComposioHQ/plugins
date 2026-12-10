# Effect v4 core patterns

## Services and layers

Define a service with `Context.Service<Service, Shape>()("Service")`. Build a layer with `Layer.succeed` for a static implementation or `Layer.effect` for effectful construction. Compose dependencies where the service is used. For tests, use `Service.of({...})` to construct a typed implementation.

Use existing platform services for filesystem, paths, standard I/O and processes. Add a domain service when it represents a dependency callers need to supply or replace.

## Errors and parsing

```ts
import { Effect, Schema } from "effect";

class InvalidCase extends Schema.TaggedError<InvalidCase>()("InvalidCase", {
  message: Schema.String,
  cause: Schema.Unknown,
}) {}

const caseFile = Schema.fromJsonString(Schema.Struct({ prompt: Schema.NonEmptyString }));

const parseCase = (contents: string) => Schema.decodeUnknownEffect(caseFile)(contents).pipe(
  Effect.mapError(cause => new InvalidCase({ message: "Invalid case file", cause }))
);
```

Yield a tagged error directly in a generator to fail the effect. Keep platform errors intact when callers can use them. Use `Schema.decodeUnknownEffect` for required inputs and `Schema.decodeUnknownOption` for best-effort probes where invalid data is an expected absence.

## Promise boundaries and time

Use `Effect.tryPromise({ try, catch })` when a promise can reject. Pass the supplied abort signal when the API supports it. Use `Effect.promise` for promises that cannot reject. Keep pure calculations outside the workflow when they need no services or typed error handling.

Use Effect's clock for timeouts and timing. For deterministic time-based tests, fork the work and advance the test clock before joining the fiber.
