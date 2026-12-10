import { Console, Effect, FileSystem, Path, Schema, Stdio } from "effect";

const SkillName = Schema.String.check(Schema.isMaxLength(64), Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/));
export const validName = Schema.is(SkillName);

class SkillScaffoldError extends Schema.TaggedError<SkillScaffoldError>()("SkillScaffoldError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const stdio = yield* Stdio.Stdio;
  const [name, ...extra] = yield* stdio.args;

  if (!validName(name) || extra.length) {
    return yield* new SkillScaffoldError({
      message: "Usage: bun run new:skill <name>. Use up to 64 lowercase letters, digits and single hyphens.",
    });
  }

  const directory = path.join("skills", name);

  yield* fs.makeDirectory("skills", { recursive: true });
  yield* fs.makeDirectory(directory).pipe(
    Effect.catchReason(
      "PlatformError",
      "AlreadyExists",
      (_reason, cause) =>
        new SkillScaffoldError({
          message: `${directory} already exists. Choose a new name or edit the existing skill.`,
          cause,
        }),
    ),
  );

  const entry = path.join(directory, "SKILL.md");

  yield* fs.writeFileString(
    entry,
    `---\nname: ${name}\ndescription: Describe what this skill does and when to use it.\n---\n\n# ${name}\n\nWrite the steps for completing the task here.\n`,
    { flag: "wx" },
  );
  yield* Console.log(`Created ${entry}`);
});

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");

  BunRuntime.runMain(
    main.pipe(
      Effect.tapError((error) => Console.error(error.message)),
      Effect.provide(BunServices.layer),
    ),
    { disableErrorReporting: true },
  );
}
