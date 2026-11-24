export type SearchSource =
  | "tiles"
  | "bookmarks"
  | "notes"
  | "events"
  | "birthdays"
  | "holidays"
  | "commands";
export type ParsedSearch = {
  text: string;
  sources: SearchSource[];
  terms?: Partial<Record<SearchSource, string>>;
  profile?: string;
  tag?: string;
  range?: "today" | "tomorrow" | "week";
  command: boolean;
};

/** Remove complete recognized filter tokens, including quoted values. */
export function removeSearchFilter(raw: string, kind: "source" | "profile" | "tag", source?: SearchSource): string {
  const sourceNames: Record<string, string> = {
    tiles: "(?:плитки|tiles)", bookmarks: "(?:закладки|bookmarks)",
    notes: "(?:заметки|notes)", events: "(?:календарь|calendar)",
    birthdays: "(?:дни\\s+рождения|birthdays)", holidays: "(?:праздники|holidays)",
    commands: "(?:команды|commands)",
  };
  const key = kind === "source" ? sourceNames[source ?? ""] : kind === "profile" ? "(?:профиль|profile)" : "(?:тег|tag)";
  if (!key) return raw;
  return raw.replace(new RegExp(`(^|\\s)${key}:\\s*(?:"[^"]*"|'[^']*'|[^\\s]+)`, "giu"), " ").replace(/\s+/g, " ").trim();
}

/** Parse the small, local search grammar without changing ordinary search text. */
export function parseSearchQuery(raw: string): ParsedSearch {
  const command = /^\s*>/.test(raw);
  let text = command ? raw.replace(/^\s*>\s*/, "") : raw;
  const result: ParsedSearch = { text, sources: [], command };
  if (command) return result;
  const filters: Array<[RegExp, (value: string) => void]> = [
    [
      /(?:^|\s)(?:заметки|notes):\s*("[^"]+"|'[^']+'|\S+)/giu,
      (v) => {
        result.sources.push("notes");
        (result.terms ??= {}).notes = [
          result.terms?.notes,
          v.replace(/^[^:]+:/, "").replace(/["']/g, ""),
        ]
          .filter(Boolean)
          .join(" ");
        result.text = result.text.replace(v, " ");
      },
    ],
    [
      /(?:^|\s)(?:закладки|bookmarks):\s*("[^"]+"|'[^']+'|\S+)/giu,
      (v) => {
        result.sources.push("bookmarks");
        (result.terms ??= {}).bookmarks = [
          result.terms?.bookmarks,
          v.replace(/^[^:]+:/, "").replace(/["']/g, ""),
        ]
          .filter(Boolean)
          .join(" ");
        result.text = result.text.replace(v, " ");
      },
    ],
    [
      /(?:^|\s)(?:календарь|calendar):\s*("[^"]+"|'[^']+'|\S+)/giu,
      (v) => {
        result.sources.push("events");
        const day = v
          .replace(/^[^:]+:/, "")
          .replace(/["']/g, "")
          .trim()
          .toLowerCase();
        if (/^(завтра|tomorrow)$/.test(day)) result.range = "tomorrow";
        else if (/^(сегодня|today)$/.test(day)) result.range = "today";
        else if (/^(следующие 7 дней|next 7 days)$/.test(day))
          result.range = "week";
        else
          (result.terms ??= {}).events = [result.terms?.events, day]
            .filter(Boolean)
            .join(" ");
        result.text = result.text.replace(v, " ");
      },
    ],
    [
      /(?:^|\s)профиль:("[^"]+"|'[^']+'|[^\s]+)/giu,
      (v) => {
        result.profile = v.replace(/^\s*профиль:/i, "").replace(/["']/g, "");
        result.text = result.text.replace(v, " ");
      },
    ],
    [
      /(?:^|\s)profile:("[^"]+"|'[^']+'|[^\s]+)/giu,
      (v) => {
        result.profile = v.replace(/^\s*profile:/i, "").replace(/["']/g, "");
        result.text = result.text.replace(v, " ");
      },
    ],
    [
      /(?:^|\s)тег:("[^"]+"|'[^']+'|[^\s]+)/giu,
      (v) => {
        result.tag = v.replace(/^\s*тег:/i, "").replace(/["']/g, "");
        result.text = result.text.replace(v, " ");
      },
    ],
    [
      /(?:^|\s)tag:("[^"]+"|'[^']+'|[^\s]+)/giu,
      (v) => {
        result.tag = v.replace(/^\s*tag:/i, "").replace(/["']/g, "");
        result.text = result.text.replace(v, " ");
      },
    ],
  ];
  for (const [pattern, apply] of filters) {
    for (const match of [...result.text.matchAll(pattern)])
      if (match[0]) apply(match[0]);
  }
  const phrase = result.text
    .trim()
    .toLocaleLowerCase()
    .replace(/[?!.]+$/, "");
  if (
    /^(что у меня )?(на )?завтра$|^what (do i have|is on) tomorrow$/.test(
      phrase,
    )
  ) {
    result.range = "tomorrow";
    result.sources.push("events");
    result.text = "";
  } else if (/^(сегодня|today)$/.test(phrase)) {
    result.range = "today";
    result.sources.push("events");
    result.text = "";
  } else if (/^(следующие 7 дней|next 7 days)$/.test(phrase)) {
    result.range = "week";
    result.sources.push("events");
    result.text = "";
  }
  result.sources = [...new Set(result.sources)];
  if (result.terms)
    for (const key of Object.keys(result.terms) as SearchSource[])
      result.terms[key] = result.terms[key]?.trim();
  result.text = result.text.replace(/["']/g, "").replace(/\s+/g, " ").trim();
  return result;
}
