import { Schema } from "effect";

export class EvalUsageError extends Schema.TaggedError<EvalUsageError>()("EvalUsageError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

export class EvalSnapshotError extends Schema.TaggedError<EvalSnapshotError>()("EvalSnapshotError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

export class EvalCaseFailed extends Schema.TaggedError<EvalCaseFailed>()("EvalCaseFailed", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

export class HarnessUnavailable extends Schema.TaggedError<HarnessUnavailable>()("HarnessUnavailable", {
  message: Schema.String,
}) {}

export class TranscriptMalformed extends Schema.TaggedError<TranscriptMalformed>()("TranscriptMalformed", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}
