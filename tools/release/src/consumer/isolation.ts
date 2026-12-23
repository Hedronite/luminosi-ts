// How a child process is run with no network. Each way is tried by running `true` under it; where none works the test
// fails. It never runs the consumer with the network open.

export interface Isolation {
  readonly name: string;
  /** The command line that runs `command` with the network cut and these variables set. */
  readonly wrap: (command: readonly string[], env: Readonly<Record<string, string>>) => readonly string[];
}

const pairs = (env: Readonly<Record<string, string>>): readonly string[] =>
  Object.entries(env).map(([key, value]) => `${key}=${value}`);

/** The ways to cut the network on a platform, in the order they are tried. */
export function isolationsFor(
  platform: string,
  user: { readonly uid: number; readonly gid: number },
): readonly Isolation[] {
  if (platform === "darwin") {
    return [
      {
        name: "sandbox-exec, deny network*",
        wrap: (command, env) => [
          "sandbox-exec",
          "-p",
          "(version 1)(allow default)(deny network*)",
          "env",
          ...pairs(env),
          ...command,
        ],
      },
    ];
  }
  if (platform !== "linux") return [];
  return [
    // A user and network namespace of our own, where the kernel lets an ordinary user make one.
    {
      name: "unshare, own user and network namespace",
      wrap: (command, env) => ["unshare", "--map-root-user", "--net", "--", "env", ...pairs(env), ...command],
    },
    // Where it does not (Ubuntu restricts it), root makes the network namespace and hands straight back to this user.
    {
      name: "sudo unshare, own network namespace",
      wrap: (command, env) => [
        "sudo",
        "-n",
        "unshare",
        "--net",
        "--",
        "setpriv",
        `--reuid=${String(user.uid)}`,
        `--regid=${String(user.gid)}`,
        "--clear-groups",
        "--",
        "env",
        ...pairs(env),
        ...command,
      ],
    },
  ];
}

/** The first way that runs here. Throws, saying why nothing is run, if there is none. */
export function chooseIsolation(
  candidates: readonly Isolation[],
  runs: (command: readonly string[]) => boolean,
): Isolation {
  const found = candidates.find((one) => runs(one.wrap(["true"], {})));
  if (found === undefined) {
    throw new Error(
      `no way to cut the network here (tried: ${candidates.map((one) => one.name).join("; ") || "nothing for this platform"}). The consumer test is not run, and that is a failure, not a skip.`,
    );
  }
  return found;
}
