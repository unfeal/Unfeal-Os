type LinkableNote = { id: string; title: string; content: string };

const normalizeTitle = (value: string) => value.trim().normalize("NFC").toLowerCase();

export function readWikiLink(value: string) {
  const [destination, label] = value.split("|", 2);
  const target = destination.split("#", 1)[0].trim();
  return { target, label: label?.trim() || destination.trim() };
}

export function indexNoteLinks<T extends LinkableNote>(notes: T[]) {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const byTitle = new Map<string, T | null>();
  for (const note of notes) {
    const title = normalizeTitle(note.title);
    byTitle.set(title, byTitle.has(title) ? null : note);
  }

  function resolve(value: string) {
    const { target } = readWikiLink(value);
    return byId.get(target) ?? byTitle.get(normalizeTitle(target)) ?? undefined;
  }

  const outgoing = new Map<string, T[]>();
  const incoming = new Map<string, T[]>();
  for (const note of notes) {
    const targets = new Map<string, T>();
    const markdown = note.content.replace(/^```[^\n]*\n[\s\S]*?(?:^\s*```[^\n]*$|(?![\s\S]))|`[^`\n]+`/gm, "");
    for (const match of markdown.matchAll(/(?<![\\!])\[\[([^\[\]\n]+)\]\]/g)) {
      const target = resolve(match[1]);
      if (target && target.id !== note.id) targets.set(target.id, target);
    }
    outgoing.set(note.id, [...targets.values()]);
    for (const target of targets.values()) {
      const sources = incoming.get(target.id) || [];
      sources.push(note);
      incoming.set(target.id, sources);
    }
  }
  return { resolve, outgoing, incoming };
}
