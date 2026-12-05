import { useEffect, useId, useRef, useState } from "react";
import {
  calendarEntries,
  readCalendar,
  refreshGoogle,
  type Entry,
} from "./calendar";
import { plus, validRange, type Range } from "./dates";
import {
  safeURL,
  sources,
  type Deck,
  type Profile,
  type Tile,
  type Note,
} from "./model";
import { extension } from "./storage";
import { Check, useText } from "./ui";
import { parseSearchQuery, removeSearchFilter, type SearchSource } from "./search-query";
type Action = { label: string; run: () => void; detail?: string; url?: string; type?: SearchSource | 'web' };
type Props = {
  className?: string
  deck: Deck;
  profile: Profile;
  profileName: (profile: Profile) => string;
  setProfile: (id: string) => void;
  data: Awaited<ReturnType<typeof readCalendar>>;
  day: string;
  bookmarks: { title: string; url: string }[];
  openTile: (t: Tile) => void;
  bookmarksAvailable: boolean;
  openCalendar: () => void;
  openNote: (n: Note) => void;
  newNote?: (title: string) => void;
  openEvent: (e: Entry) => void;
  actions: Action[];
  fail: (e: unknown) => void;
};
const labels: Record<SearchSource, [string, string]> = {
  tiles: ["Tiles", "Плитки"],
  bookmarks: ["Chrome bookmarks", "Закладки Chrome"],
  notes: ["Notes", "Заметки"],
  events: ["Calendar events", "События календаря"],
  birthdays: ["Birthdays", "Дни рождения"],
  holidays: ["Holidays", "Праздники"],
  commands: ["Commands", "Команды"],
};
export function Search({
  className,
  deck,
  profile,
  profileName,
  setProfile,
  data,
  day,
  bookmarks,
  bookmarksAvailable,
  openCalendar,
  openTile,
  openNote,
  newNote,
  openEvent,
  actions,
  fail,
}: Props) {
  const t = useText(),
    uid = useId(),
    input = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement>(null);
  const [query, setQuery] = useState(
      () => new URLSearchParams(location.search).get("search") ?? "",
    ),
    [expanded, setExpanded] = useState(() =>
      new URLSearchParams(location.search).has("search"),
    ),
    [selection, setSelection] = useState(-1);
  const [busy, setBusy] = useState(false),
    [selectedSources, setSelectedSources] = useState<SearchSource[] | null>(
      () =>
        deck.preferences.searchDefaults?.length
          ? deck.preferences.searchDefaults
          : null,
    );
  const [sourceMenu, setSourceMenu] = useState(false),
    [allProfiles, setAllProfiles] = useState(false);
  const [showExamples, setShowExamples] = useState(false);
  const [tag, setTag] = useState(""),
    [group, setGroup] = useState(""),
    [favorites, setFavorites] = useState(false),
    [recent, setRecent] = useState(false),
    [later, setLater] = useState(false),
    [range, setRange] = useState<Range>();
  const parsed = parseSearchQuery(query),
    command = parsed.command;
  const queryText = parsed.text.toLocaleLowerCase();
  const activeRange =
    parsed.range === "tomorrow"
      ? { from: plus(day, 1), to: plus(day, 1) }
      : parsed.range === "today"
        ? { from: day, to: day }
        : parsed.range === "week"
          ? { from: day, to: plus(day, 6) }
          : (range ?? { from: day, to: plus(day, 6) });
  const needle = command
    ? query
        .replace(/^\s*>\s*/, "")
        .trim()
        .toLocaleLowerCase()
    : queryText;
  const commandWords = needle.split(/\s+/).filter(Boolean);
  const containsWords = (value: string, words: string[]) => {
    if (!words.length) return true;
    const lower = value.toLocaleLowerCase();
    return words.every((word) => lower.includes(word));
  };
  const wordsBySource = new Map<SearchSource, string[]>();
  const matchFor = (value: string, source: SearchSource) => {
    let words = wordsBySource.get(source);
    if (!words) {
      words = [parsed.terms?.[source], parsed.text]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      wordsBySource.set(source, words);
    }
    return containsWords(value, words);
  };
  const activeTag = parsed.tag || tag;
  const tagMatch = (values: string[]) =>
    !activeTag ||
    values.some((v) => v.toLowerCase() === activeTag.toLowerCase());
  const enabled = deck.preferences.sources;
  const selected: SearchSource[] = parsed.sources.length
    ? parsed.sources
    : (selectedSources ?? [...sources]);
  const show = (source: (typeof sources)[number]) =>
    enabled[source] &&
    selected.includes(source) &&
    ((!parsed.range && !range) ||
      ["events", "birthdays", "holidays"].includes(source)) &&
    (!(favorites || recent || later || group) || source === "tiles") &&
    (!activeTag || source === "tiles" || source === "notes");
  const results: Action[] = [];
  if (command) {
    results.push(...actions.filter((a) => containsWords(a.label, commandWords)));
  } else if (expanded) {
    const profileAliases: Record<string, string> = {
      работа: "work",
      учёба: "study",
      учеба: "study",
      личное: "personal",
    };
    const wantedProfile = parsed.profile
      ? (profileAliases[parsed.profile.toLocaleLowerCase()] ??
        parsed.profile.toLocaleLowerCase())
      : undefined;
    const owners =
      allProfiles || parsed.profile
        ? deck.profiles.filter(
            (p) =>
              !wantedProfile ||
              [p.name, p.id].some(
                (n) => n.toLocaleLowerCase() === wantedProfile,
              ),
          )
        : [profile];
    if (show("tiles"))
      for (const owner of owners)
        for (const tile of owner.tiles) {
          if (
            tagMatch(tile.tags) &&
            (!group || group === tile.group) &&
            (!favorites || tile.favorite) &&
            (!later || tile.later) &&
            (!recent || (tile.opened ?? 0) >= Date.now() - 7 * 86400000) &&
            matchFor([tile.title, tile.url, ...tile.tags].join(" "), "tiles")
          )
            results.push({
              type: 'tiles',
              label: tile.title,
              detail: [
                profileName(owner),
                owner.groups.find((group) => group.id === tile.group)?.name,
              ].filter(Boolean).join(" · "),
              url: tile.url || undefined,
              run: () => {
                if (owner.id !== profile.id) setProfile(owner.id);
                openTile(tile);
              },
            });
        }
    if (show("notes"))
      for (const note of deck.notes)
        if (
          tagMatch(note.tags) &&
          matchFor([note.title, note.body, ...note.tags].join(" "), "notes")
        )
          results.push({
            type: 'notes',
            label: note.title,
            run: () => openNote(note),
          });
    if (show("bookmarks"))
      for (const b of bookmarks)
        if (matchFor(b.title + " " + b.url, "bookmarks"))
          results.push({
            type: 'bookmarks',
            label: b.title || b.url,
            detail: "Chrome",
            url: b.url,
            run: () => window.open(b.url, "_blank", "noopener,noreferrer"),
          });
    for (const entry of calendarEntries(deck, data, activeRange))
      if (
        show(entry.type) &&
        matchFor(entry.title + " " + entry.source, entry.type)
      ) {
        const cachedGoogle = data.google.entries.some(
          (cached) => cached.id === entry.id,
        );
        results.push({
          type: entry.type,
          label: entry.title,
          url: entry.url,
          detail: `${entry.date} · ${entry.source}${cachedGoogle ? " · " + t("cached Google", "кэш Google") : ""}`,
          run: () => openEvent(entry),
        });
      }
    if (needle) {
      const score = (item: Action) =>
        item.label.trim().toLocaleLowerCase() === needle
          ? 2
          : item.url &&
              safeURL(item.url) &&
              new URL(item.url).hostname
                .replace(/^www\./, "")
                .toLocaleLowerCase() === needle.replace(/^www\./, "")
            ? 1
            : 0;
      results.sort((a, b) => score(b) - score(a));
      if (!dateQuery())
        results.push({
          type: 'web',
          label:
            t("Search the web for", "Искать в интернете") + " · " + parsed.text,
          run: () =>
            window.open(
              "https://www.google.com/search?q=" +
                encodeURIComponent(parsed.text),
              "_blank",
              "noopener,noreferrer",
            ),
        });
    }
    function dateQuery() {
      return !!parsed.range;
    }
    if (newNote && needle && !parsed.range && show("notes"))
      results.push({
        type: 'notes',
        label: t("New note", "Новая заметка") + " · " + parsed.text,
        run: () => newNote(parsed.text),
      });
  }
  const visible = results.slice(0, 30),
    choose = (i: number) => {
      visible[i]?.run();
      setExpanded(false);
    };
  useEffect(() => {
    if (new URLSearchParams(location.search).has("search"))
      input.current?.focus();
  }, []);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.key !== deck.preferences.shortcut ||
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement | null)?.closest(
          "input,textarea,select,[contenteditable]",
        )
      )
        return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [deck.preferences.shortcut]);
  useEffect(
    () => setSelection(-1),
    [
      query,
      selectedSources,
      tag,
      group,
      favorites,
      recent,
      later,
      range,
      allProfiles,
    ],
  );
  const google = data.google,
    coverage =
      google.coverage && google.zone === deck.preferences.zone
        ? `${google.coverage.from} → ${google.coverage.to}`
        : "—";
  const sourceNames = (list: SearchSource[]) =>
    list.map((s) => t(...labels[s])).join(", ");
  const calendarSources: SearchSource[] = ["events", "birthdays", "holidays"];
  const miniScope = !selectedSources?.length ? ""
    : selectedSources.length === calendarSources.length && calendarSources.every((source) => selectedSources.includes(source)) ? "calendar"
    : selectedSources.length === 1 && ["tiles", "bookmarks", "notes"].includes(selectedSources[0]) ? selectedSources[0] : "saved";
  return (
    <div
      className={`search ${className ?? ''} ${deck.preferences.advancedSearch ? '' : 'mini-search'}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false);
      }}
      onFocus={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          previousFocus.current = e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null;
        }
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !expanded) return;
        e.preventDefault();
        e.stopPropagation();
        setExpanded(false);
        if (previousFocus.current?.isConnected) previousFocus.current.focus();
        else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }}
    >
      <label className="search-box">
        <span className="search-icon" aria-hidden="true" />
        <input
          ref={input}
          role="combobox"
          aria-label={t("Search workspace", "Поиск по рабочему пространству")}
          aria-expanded={expanded}
          aria-autocomplete="list"
          aria-controls={expanded ? uid : undefined}
          aria-activedescendant={
            expanded && visible[selection] ? uid + "-" + selection : undefined
          }
          value={query}
          onFocus={() => setExpanded(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setExpanded(true);
          }}
          placeholder={t(
            "Search anything or type >",
            "Поиск или команда через >",
          )}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setExpanded(true);
              if (!visible.length) return;
              const step = e.key === "ArrowDown" ? 1 : -1;
              const start = selection < 0 ? (step === 1 ? -1 : 0) : selection;
              const next = (start + step + visible.length) % visible.length;
              setSelection(next);
              document.getElementById(uid + "-" + next)?.scrollIntoView({ block: "nearest" });
            }
            if (e.key === "Enter" && expanded) {
              e.preventDefault();
              choose(Math.max(0, selection));
            }
          }}
        />
        <kbd>{deck.preferences.shortcut}</kbd>
      </label>
      {expanded && (
        <div className="search-pop">
          {!command && (
            <>
              {deck.preferences.advancedSearch ? (
                <div className="search-scope">
                  <button aria-expanded={sourceMenu} onClick={() => setSourceMenu((open) => !open)}>
                    {t("Choose sources", "Выбрать источники")} ▾
                  </button>
                  {selectedSources && <button onClick={() => setSelectedSources(null)}>
                    {t("Reset filters", "Сбросить фильтры")} ×
                  </button>}
                </div>
              ) : (
                <select className="mini-search-scope" aria-label={t("Search source", "Источник поиска")}
                  value={miniScope}
                  onChange={(event) => {
                    const source = event.target.value
                    setSelectedSources(source === "calendar" ? calendarSources : source ? [source as SearchSource] : null)
                  }}>
                  <option value="">{t("All", "Всё")}</option>
                  {(["tiles", "bookmarks", "notes"] as const).map((source) => <option key={source} value={source}>{t(...labels[source])}</option>)}
                  <option value="calendar">{t("Calendar", "Календарь")}</option>
                  {miniScope === "saved" && <option value="saved">{t("Saved sources", "Сохранённые источники")}</option>}
                </select>
              )}
              {deck.preferences.advancedSearch && sourceMenu && (
                <div className="filters source-options">
                  {(
                    [
                      "tiles",
                      "bookmarks",
                      "notes",
                      "events",
                      "birthdays",
                      "holidays",
                      "commands",
                    ] as SearchSource[]
                  ).map((s) => (
                    <Check
                      key={s}
                      label={t(...labels[s])}
                      value={selectedSources?.includes(s) ?? s !== "commands"}
                      set={(v) =>
                        setSelectedSources((old) => {
                          const next = new Set<SearchSource>(
                            old ??
                              ([
                                "tiles",
                                "bookmarks",
                                "notes",
                                "events",
                                "birthdays",
                                "holidays",
                              ] as SearchSource[]),
                          );
                          if (v) next.add(s);
                          else next.delete(s);
                          return Array.from(next);
                        })
                      }
                    />
                  ))}
                </div>
              )}
              <div className="search-chips">
                {selectedSources?.map((s) => (
                  <button
                    key={"selected-" + s}
                    onClick={() =>
                      setSelectedSources(
                        (old) => old?.filter((item) => item !== s) ?? null,
                      )
                    }
                  >
                    {t(...labels[s])} ×
                  </button>
                ))}
                {parsed.sources.map((s) => (
                  <button
                    key={s}
                    onClick={() =>
                      setQuery(removeSearchFilter(query, "source", s))
                    }
                  >
                    {t(...labels[s])} ×
                  </button>
                ))}
                {parsed.tag && (
                  <button
                    onClick={() =>
                      setQuery(removeSearchFilter(query, "tag"))
                    }
                  >
                    #{parsed.tag} ×
                  </button>
                )}
                {parsed.profile && (
                  <button
                    onClick={() =>
                      setQuery(removeSearchFilter(query, "profile"))
                    }
                  >
                    {parsed.profile} ×
                  </button>
                )}
              </div>
              {extension &&
                selected.includes("bookmarks") &&
                !bookmarksAvailable && (
                  <p className="muted">
                    {t(
                      "Chrome bookmarks need permission.",
                      "Для поиска по закладкам Chrome нужно разрешение.",
                    )}{" "}
                    <button
                      onClick={() =>
                        void chrome.permissions
                          .request({ permissions: ["bookmarks"] })
                          .catch(fail)
                      }
                    >
                      {t("Allow bookmarks", "Разрешить закладки")}
                    </button>
                  </p>
                )}
              {selected.includes("events") && !data.google.selected.length && (
                <p className="muted">
                  {t(
                    "Google Calendar is not connected. Local birthdays, holidays and imported calendars remain searchable.",
                    "Google Календарь не подключён. Локальные дни рождения, праздники и импортированные календари доступны.",
                  )}{" "}
                  <button onClick={openCalendar}>
                    {t("Open calendar", "Открыть календарь")}
                  </button>
                </p>
              )}
              <div className="button-row search-profile">
                <Check
                  label={t("Current profile", "Текущий профиль")}
                  value={!allProfiles}
                  set={() => setAllProfiles(false)}
                />
                <Check
                  label={t("All profiles", "Все профили")}
                  value={allProfiles}
                  set={() => setAllProfiles(true)}
                />
              </div>
              {deck.preferences.contextHints !== false &&
                (!query && !showExamples ? (
                  <p className="muted search-examples">
                    {t(
                      "Everything · Notes · Calendar",
                      "Всё · Заметки · Календарь",
                    )}{" "}
                    ·{" "}
                    <button onClick={() => setShowExamples(true)}>
                      {t("Query examples", "Примеры запросов")}
                    </button>
                  </p>
                ) : (
                  <p className="muted search-examples">
                    {t(
                      "Examples: notes: interview · bookmarks: docker · calendar: tomorrow · profile:Work github · tag:devops linux · > new note · What do I have tomorrow?",
                      "Примеры: заметки: интервью · закладки: docker · календарь: завтра · профиль:Работа github · тег:devops linux · > новая заметка · Что у меня завтра?",
                    )}
                  </p>
                ))}
              <div className="filters">
                <label>
                  {t("Tag", "Тег")}
                  <input value={tag} onChange={(e) => setTag(e.target.value)} />
                </label>
                <label>
                  {t("Group", "Группа")}
                  <select
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                  >
                    <option value="">{t("All", "Все")}</option>
                    {profile.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Check
                  label={t("Favorites", "Избранное")}
                  value={favorites}
                  set={setFavorites}
                />
                <Check
                  label={t("Recent", "Недавние")}
                  value={recent}
                  set={setRecent}
                />
                <Check
                  label={t("Read later", "На потом")}
                  value={later}
                  set={setLater}
                />
              </div>
              <div className="button-row">
                {[
                  [t("Today", "Сегодня"), 0, 0],
                  [t("Tomorrow", "Завтра"), 1, 1],
                  [t("Next 7 days", "Следующие 7 дней"), 0, 6],
                ].map(([label, a, b]) => (
                  <button
                    key={label}
                    aria-pressed={
                      parsed.range ===
                        (a === 1 ? "tomorrow" : b === 0 ? "today" : "week") ||
                      (!!range && !parsed.range)
                    }
                    onClick={() =>
                      setRange({ from: plus(day, +a), to: plus(day, +b) })
                    }
                  >
                    {label}
                  </button>
                ))}
                <button onClick={() => setRange(undefined)}>
                  {t("Clear dates", "Очистить даты")}
                </button>
              </div>
              <div className="filters">
                <label>
                  {t("From", "С")}
                  <input
                    type="date"
                    value={range?.from ?? ""}
                    onChange={(e) =>
                      setRange({
                        from: e.target.value,
                        to: range?.to || e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  {t("Through", "По")}
                  <input
                    type="date"
                    value={range?.to ?? ""}
                    onChange={(e) =>
                      setRange({
                        from: range?.from || e.target.value,
                        to: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <p className="muted">
                {validRange(activeRange)
                  ? `${activeRange.from} → ${activeRange.to} · ${deck.preferences.zone}`
                  : t("Invalid date range", "Некорректный диапазон")}{" "}
                · {t("Google cache", "Кэш Google")}: {coverage}
              </p>
              {!!google.selected.length && (
                <button
                  disabled={busy || !validRange(activeRange)}
                  onClick={() => {
                    setBusy(true);
                    void refreshGoogle(activeRange, deck.preferences.zone)
                      .catch(fail)
                      .finally(() => setBusy(false));
                  }}
                >
                  {t(
                    "Refresh Google for this range",
                    "Обновить Google за этот период",
                  )}
                </button>
              )}
            </>
          )}
          {command && (
            <p className="muted">
              {t("Commands mode", "Режим команд")} · {sourceNames(["commands"])}
            </p>
          )}
          <div role="listbox" id={uid} aria-label={t("Search results", "Результаты поиска")}>
            {visible.map((a, i) => (
              <button
                className="search-result"
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === selection}
                id={uid + "-" + i}
                key={i}
                onMouseEnter={() => setSelection(i)}
                onClick={() => choose(i)}
              >
                <span className="search-result-icon" aria-hidden="true">{a.type==='tiles'?'▦':a.type==='bookmarks'?'↗':a.type==='notes'?'▤':a.type==='events'?'◷':a.type==='birthdays'?'♡':a.type==='holidays'?'✳':a.type==='web'?'⌕':'›'}</span>
                <span className="search-result-title" title={a.label}>{a.label}</span>
                <small className="search-result-type">{a.type ? a.type==='web'?t('Web','Интернет'):t(...labels[a.type]) : command?t('Command','Команда'):a.detail}</small>
                {a.type && a.detail && (
                  <small className="search-result-detail" title={a.detail}>{a.detail}</small>
                )}
              </button>
            ))}
          </div>
          {visible[selection]?.url && (
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(visible[selection].url!)
                  .catch(fail)
              }
            >
              {t("Copy selected URL", "Скопировать выбранный URL")}
            </button>
          )}
          {!visible.length && <p>{t("No results", "Ничего не найдено")}</p>}
        </div>
      )}
    </div>
  );
}
