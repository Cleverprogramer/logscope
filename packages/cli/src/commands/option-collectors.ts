/** Commander collector for repeatable string options such as --exclude. */
export function collectStringOption(value: string, previous: string[] = []): string[] {
  previous.push(value);
  return previous;
}
