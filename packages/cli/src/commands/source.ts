import type { Command } from "commander";

export function kubernetesArgs(options: { pod?: string; selector?: string; namespace?: string; container?: string;
  allContainers?: boolean; previous?: boolean; follow?: boolean; since?: string; tail?: string }) {
  if (!options.pod && !options.selector) throw new Error("provide --pod or --selector");
  if (options.pod && options.selector) throw new Error("use either --pod or --selector");
  const args = ["logs", options.pod ?? "--selector", ...(options.pod ? [] : [options.selector!])];
  if (options.namespace) args.push("--namespace", options.namespace);
  if (options.container) args.push("--container", options.container);
  if (options.allContainers) args.push("--all-containers=true");
  if (options.previous) args.push("--previous");
  if (options.follow) args.push("--follow");
  if (options.since) args.push("--since", options.since);
  if (options.tail) args.push("--tail", options.tail);
  return args;
}

export function journalArgs(options: { unit: string; since?: string; follow?: boolean; lines?: string }) {
  if (!options.unit.trim()) throw new Error("provide a non-empty --unit");
  const args = ["--output=cat", "--unit", options.unit];
  if (options.since) args.push("--since", options.since);
  if (options.lines) args.push("--lines", options.lines);
  if (options.follow) args.push("--follow");
  return args;
}

export async function forwardSource(command: string, args: string[]) {
  const child = Bun.spawn([command, ...args], { stdout: "inherit", stderr: "inherit" });
  const code = await child.exited;
  if (code !== 0) process.exitCode = code;
}

export function registerSourceCommand(program: Command) {
  const source = program.command("source").description("Stream logs from Kubernetes or systemd journal");
  source.command("kubernetes").description("Stream kubectl logs; pipe into logscope read -")
    .option("--pod <name>", "pod name").option("--selector <labels>", "pod label selector")
    .option("-n, --namespace <name>").option("-c, --container <name>").option("--all-containers")
    .option("--previous").option("-f, --follow").option("--since <duration>").option("--tail <lines>")
    .action(async (options: Parameters<typeof kubernetesArgs>[0]) => {
      try { await forwardSource("kubectl", kubernetesArgs(options)); }
      catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
  source.command("journal").description("Stream systemd journal entries; pipe into logscope read -")
    .requiredOption("-u, --unit <name>", "systemd unit name").option("--since <time>").option("-f, --follow")
    .option("-n, --lines <count>")
    .action(async (options: Parameters<typeof journalArgs>[0]) => {
      try { await forwardSource("journalctl", journalArgs(options)); }
      catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
