import {
  startTransition,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import civicsData from "./data/civicsData.json";

type CivicsItem = (typeof civicsData)[number];
type OrderMode = "sequence" | "random";
type AudioLanguage = "en" | "zh";

type SectionGroup = {
  key: string;
  en: string;
  zh: string;
  items: CivicsItem[];
};

type CategoryGroup = {
  key: string;
  en: string;
  zh: string;
  itemCount: number;
  sections: SectionGroup[];
};

const allItems = civicsData as CivicsItem[];
const starredIds = allItems.filter((item) => item.special).map((item) => item.id);
const itemMap = new Map(allItems.map((item) => [item.id, item]));

function buildGroups(items: CivicsItem[]) {
  const categoryMap = new Map<string, CategoryGroup>();

  for (const item of items) {
    const categoryKey = item.category.en;
    const sectionKey = `${item.category.en}__${item.section.en}`;
    let categoryGroup = categoryMap.get(categoryKey);

    if (!categoryGroup) {
      categoryGroup = {
        key: categoryKey,
        en: item.category.en,
        zh: item.category.zh,
        itemCount: 0,
        sections: [],
      };
      categoryMap.set(categoryKey, categoryGroup);
    }

    categoryGroup.itemCount += 1;

    let sectionGroup = categoryGroup.sections.find((section) => section.key === sectionKey);
    if (!sectionGroup) {
      sectionGroup = {
        key: sectionKey,
        en: item.section.en,
        zh: item.section.zh,
        items: [],
      };
      categoryGroup.sections.push(sectionGroup);
    }

    sectionGroup.items.push(item);
  }

  return Array.from(categoryMap.values());
}

const fullGroups = buildGroups(allItems);
const initialCategoryKeys = new Set<string>([fullGroups[0]?.key].filter(Boolean));
const initialSectionKeys = new Set<string>(
  fullGroups[0]?.sections.map((section) => section.key) ?? [],
);

function toggleInSet<T>(previous: Set<T>, value: T) {
  const next = new Set(previous);
  if (next.has(value)) {
    next.delete(value);
  } else {
    next.add(value);
  }
  return next;
}

function setFromValues<T>(values: T[]) {
  return new Set(values);
}

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function padId(value: number) {
  return String(value).padStart(3, "0");
}

function padAnswerIndex(value: number) {
  return String(value + 1).padStart(2, "0");
}

function questionAudioPath(itemId: number, language: AudioLanguage) {
  return `/audio/questions/${language}/${padId(itemId)}.mp3`;
}

function answerAudioPath(itemId: number, answerIndex: number, language: AudioLanguage) {
  return `/audio/answers/${language}/${padId(itemId)}-${padAnswerIndex(answerIndex)}.mp3`;
}

function useSpeechPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playTokenRef = useRef(0);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stop = () => {
    playTokenRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setActiveKey(null);
    setLoadingKey(null);
  };

  const playSource = async (src: string, key: string) => {
    if (!src.trim()) {
      return;
    }

    stop();
    setError(null);
    setLoadingKey(key);
    const currentToken = playTokenRef.current;

    try {
      const audio = new Audio(src);
      audioRef.current = audio;
      setLoadingKey(null);
      setActiveKey(key);

      await new Promise<void>((resolve, reject) => {
        audio.addEventListener("ended", () => resolve(), { once: true });
        audio.addEventListener(
          "error",
          () =>
            reject(
              new Error(
                "Audio file could not be loaded. Generate the static mp3 files with `npm run generate:audio` first.",
              ),
            ),
          { once: true },
        );
        audio.play().catch(reject);
      });
    } catch (playError) {
      const message =
        playError instanceof Error ? playError.message : "Unable to play audio right now.";
      setError(message);
      throw playError;
    } finally {
      if (playTokenRef.current === currentToken) {
        setLoadingKey(null);
        setActiveKey(null);
        audioRef.current = null;
      }
    }
  };

  useEffect(() => {
    return () => {
      stop();
    };
  }, []);

  return {
    activeKey,
    loadingKey,
    error,
    setError,
    playSource,
    stop,
  };
}

function SpeakerIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M5 9.5h3.4L13 5v14l-4.6-4.5H5zM16 8.5a5 5 0 0 1 0 7M18.8 6a8.5 8.5 0 0 1 0 12"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg className={open ? "chevron chevron-open" : "chevron"} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m7 10 5 5 5-5"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export default function App() {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const [revealedAnswers, setRevealedAnswers] = useState<Set<number>>(new Set());
  const [openCategories, setOpenCategories] = useState<Set<string>>(initialCategoryKeys);
  const [openSections, setOpenSections] = useState<Set<string>>(initialSectionKeys);
  const [dictationMode, setDictationMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [orderMode, setOrderMode] = useState<OrderMode>("sequence");
  const [isDictationRunning, setIsDictationRunning] = useState(false);
  const [currentDictationId, setCurrentDictationId] = useState<number | null>(null);
  const runTokenRef = useRef(0);

  const player = useSpeechPlayer();

  const filteredItems = useMemo(() => {
    if (!deferredQuery) {
      return allItems;
    }

    return allItems.filter((item) => {
      const haystack = [
        String(item.id),
        item.category.en,
        item.category.zh,
        item.section.en,
        item.section.zh,
        item.question.en,
        item.question.zh,
        ...item.answers.flatMap((answer) => [answer.en, answer.zh]),
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(deferredQuery);
    });
  }, [deferredQuery]);

  const groups = useMemo(() => buildGroups(filteredItems), [filteredItems]);
  const visibleIds = useMemo(() => filteredItems.map((item) => item.id), [filteredItems]);
  const visibleIdSet = useMemo(() => new Set(visibleIds), [visibleIds]);
  const selectedIdList = useMemo(() => [...selectedIds].sort((left, right) => left - right), [selectedIds]);
  const selectedVisibleCount = useMemo(
    () => selectedIdList.filter((id) => visibleIdSet.has(id)).length,
    [selectedIdList, visibleIdSet],
  );

  const pauseDictation = () => {
    runTokenRef.current += 1;
    setIsDictationRunning(false);
    setCurrentDictationId(null);
    player.stop();
  };

  const speakNow = async (src: string, key: string) => {
    pauseDictation();
    try {
      await player.playSource(src, key);
    } catch {
      // Error state is already surfaced from the hook.
    }
  };

  const startDictation = () => {
    if (selectedIdList.length === 0) {
      return;
    }

    const token = runTokenRef.current + 1;
    runTokenRef.current = token;
    setIsDictationRunning(true);
    setCurrentDictationId(selectedIdList[0] ?? null);
    player.setError(null);

    void (async () => {
      try {
        while (runTokenRef.current === token) {
          const round = orderMode === "random" ? shuffle(selectedIdList) : [...selectedIdList];
          for (const itemId of round) {
            if (runTokenRef.current !== token) {
              return;
            }

            const item = itemMap.get(itemId);
            if (!item) {
              continue;
            }

            setCurrentDictationId(itemId);
            await player.playSource(questionAudioPath(itemId, "en"), `dict-q-${itemId}`);
            await wait(320);

            for (let answerIndex = 0; answerIndex < item.answers.length; answerIndex += 1) {
              if (runTokenRef.current !== token) {
                return;
              }
              await player.playSource(
                answerAudioPath(itemId, answerIndex, "en"),
                `dict-a-${itemId}-${answerIndex}`,
              );
              await wait(220);
            }

            await wait(650);
          }
        }
      } catch {
        if (runTokenRef.current === token) {
          setIsDictationRunning(false);
          setCurrentDictationId(null);
        }
      }
    })();
  };

  useEffect(() => {
    return () => {
      pauseDictation();
    };
  }, []);

  const currentDictationItem = currentDictationId ? itemMap.get(currentDictationId) : null;

  const handleExpandAll = () => {
    startTransition(() => {
      setOpenCategories(setFromValues(groups.map((group) => group.key)));
      setOpenSections(
        setFromValues(groups.flatMap((group) => group.sections.map((section) => section.key))),
      );
    });
  };

  const handleCollapseAll = () => {
    startTransition(() => {
      setOpenCategories(new Set());
      setOpenSections(new Set());
    });
  };

  return (
    <div className="app-shell">
      <main className="page">
        <section className="hero">
          <div className="hero-orbit hero-orbit-a" />
          <div className="hero-orbit hero-orbit-b" />

          <div className="hero-copy">
            <div className="eyebrow-row">
              <span className="eyebrow-pill">Cloudflare-ready</span>
              <span className="eyebrow-pill eyebrow-soft">Static audio worker deployment</span>
            </div>
            <h1>128 Civics Studio</h1>
            <p className="hero-lead">
              English questions, Chinese translations, tappable audio, and a loopable dictation
              mode tuned for mobile review.
            </p>
            <p className="hero-zh">
              128 道公民题按类别整理，支持中英对照、答案展开、点击朗读，以及顺序/随机循环的听写练习。
            </p>
          </div>

          <div className="hero-stats">
            <div className="stat-card">
              <strong>128</strong>
              <span>total questions</span>
            </div>
            <div className="stat-card">
              <strong>20</strong>
              <span>65/20 starred items</span>
            </div>
            <div className="stat-card">
              <strong>{selectedIdList.length}</strong>
              <span>selected for dictation</span>
            </div>
          </div>
        </section>

        <section className="toolbar-grid">
          <div className="toolbar-card search-card">
            <label htmlFor="search" className="field-label">
              Search / 搜索
            </label>
            <input
              id="search"
              className="search-input"
              type="search"
              placeholder="Search by question, translation, answer, or number"
              value={query}
              onChange={(event) => {
                const value = event.target.value;
                startTransition(() => setQuery(value));
              }}
            />
          </div>

          <div className="toolbar-card compact-actions">
            <button type="button" className="ghost-button" onClick={handleExpandAll}>
              Expand all
            </button>
            <button type="button" className="ghost-button" onClick={handleCollapseAll}>
              Collapse all
            </button>
            <button
              type="button"
              className={dictationMode ? "ghost-button ghost-button-active" : "ghost-button"}
              onClick={() => {
                const nextValue = !dictationMode;
                if (!nextValue) {
                  pauseDictation();
                }
                setDictationMode(nextValue);
              }}
            >
              Dictation mode
            </button>
          </div>
        </section>

        <section className="notice-card">
          <div>
            <strong>USCIS update note</strong>
            <p>
              Some answers change with elections, appointments, or the state where you live. The
              official 2025 civics PDF directs you to verify those items before your interview.
            </p>
          </div>
          <a
            className="notice-link"
            href="https://www.uscis.gov/citizenship/testupdates"
            target="_blank"
            rel="noreferrer"
          >
            Open USCIS test updates
          </a>
        </section>

        {dictationMode ? (
          <section className="dictation-panel">
            <div className="dictation-copy">
              <p className="dictation-tag">Dictation mode / 听写模式</p>
              <h2>Build a loop from any question set</h2>
              <p>
                Turn on checkboxes below, pick your order, and the app will keep playing each
                question plus its answers in a continuous cycle.
              </p>
            </div>

            <div className="dictation-controls">
              <div className="pill-row">
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => {
                    startTransition(() => setSelectedIds(setFromValues(visibleIds)));
                  }}
                >
                  Select visible ({visibleIds.length})
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => {
                    startTransition(() => setSelectedIds(setFromValues(starredIds)));
                  }}
                >
                  Starred only (20)
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => {
                    startTransition(() => setSelectedIds(new Set()));
                  }}
                >
                  Clear
                </button>
              </div>

              <div className="order-row">
                <span className="field-label">Playback order</span>
                <div className="segmented-control" role="tablist" aria-label="Playback order">
                  <button
                    type="button"
                    className={orderMode === "sequence" ? "segment active" : "segment"}
                    onClick={() => setOrderMode("sequence")}
                  >
                    Sequential
                  </button>
                  <button
                    type="button"
                    className={orderMode === "random" ? "segment active" : "segment"}
                    onClick={() => setOrderMode("random")}
                  >
                    Random
                  </button>
                </div>
              </div>

              <div className="dictation-footer">
                <div className="dictation-metrics">
                  <strong>{selectedIdList.length}</strong>
                  <span>selected</span>
                  <strong>{selectedVisibleCount}</strong>
                  <span>within current results</span>
                </div>
                <div className="dictation-buttons">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={startDictation}
                    disabled={selectedIdList.length === 0 || isDictationRunning}
                  >
                    Start loop
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={pauseDictation}
                    disabled={!isDictationRunning}
                  >
                    Pause
                  </button>
                </div>
              </div>

              {currentDictationItem ? (
                <div className="now-playing">
                  <span className="now-playing-label">Now playing</span>
                  <strong>
                    #{currentDictationItem.id} {currentDictationItem.question.en}
                  </strong>
                  <span>{currentDictationItem.question.zh}</span>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {player.error ? <section className="error-card">{player.error}</section> : null}

        <section className="results-header">
          <div>
            <strong>{filteredItems.length}</strong>
            <span>questions in view</span>
          </div>
          <div>
            <strong>{revealedAnswers.size}</strong>
            <span>answer groups expanded</span>
          </div>
        </section>

        <section className="category-list">
          {groups.map((category) => {
            const categoryOpen = deferredQuery ? true : openCategories.has(category.key);

            return (
              <article key={category.key} className="category-shell">
                <button
                  type="button"
                  className="category-toggle"
                  onClick={() => {
                    setOpenCategories((previous) => toggleInSet(previous, category.key));
                  }}
                >
                  <div className="category-title-wrap">
                    <div>
                      <p className="category-zh">{category.zh}</p>
                      <h2>{category.en}</h2>
                    </div>
                    <span className="question-count">{category.itemCount} questions</span>
                  </div>
                  <ChevronIcon open={categoryOpen} />
                </button>

                {categoryOpen ? (
                  <div className="section-list">
                    {category.sections.map((section) => {
                      const sectionOpen = deferredQuery ? true : openSections.has(section.key);

                      return (
                        <section key={section.key} className="section-shell">
                          <button
                            type="button"
                            className="section-toggle"
                            onClick={() => {
                              setOpenSections((previous) => toggleInSet(previous, section.key));
                            }}
                          >
                            <div>
                              <p className="section-zh">{section.zh}</p>
                              <h3>{section.en}</h3>
                            </div>
                            <div className="section-right">
                              <span>{section.items.length}</span>
                              <ChevronIcon open={sectionOpen} />
                            </div>
                          </button>

                          {sectionOpen ? (
                            <div className="question-list">
                              {section.items.map((item) => {
                                const answerOpen = revealedAnswers.has(item.id);
                                const selected = selectedIds.has(item.id);

                                return (
                                  <article key={item.id} className="question-card">
                                    <div className="question-meta">
                                      <div className="badge-row">
                                        <span className="number-badge">#{item.id}</span>
                                        {item.special ? (
                                          <span className="mini-badge mini-badge-star">65/20</span>
                                        ) : null}
                                        {item.is_dynamic ? (
                                          <span className="mini-badge mini-badge-dynamic">
                                            verify update
                                          </span>
                                        ) : null}
                                      </div>

                                      {dictationMode ? (
                                        <label className="select-toggle">
                                          <input
                                            type="checkbox"
                                            checked={selected}
                                            onChange={() => {
                                              startTransition(() => {
                                                setSelectedIds((previous) =>
                                                  toggleInSet(previous, item.id),
                                                );
                                              });
                                            }}
                                          />
                                          <span>Listen loop</span>
                                        </label>
                                      ) : null}
                                    </div>

                                    <div className="question-main-row">
                                      <button
                                        type="button"
                                        className="line-button line-button-primary"
                                        onClick={() =>
                                          void speakNow(
                                            questionAudioPath(item.id, "en"),
                                            `q-${item.id}-en`,
                                          )
                                        }
                                      >
                                        <span>{item.question.en}</span>
                                      </button>
                                      <button
                                        type="button"
                                        className="icon-button"
                                        onClick={() =>
                                          void speakNow(
                                            questionAudioPath(item.id, "en"),
                                            `q-${item.id}-speaker`,
                                          )
                                        }
                                        aria-label={`Play question ${item.id}`}
                                      >
                                        <SpeakerIcon />
                                      </button>
                                    </div>

                                    <button
                                      type="button"
                                      className="line-button line-button-secondary"
                                      onClick={() =>
                                        void speakNow(
                                          questionAudioPath(item.id, "zh"),
                                          `q-${item.id}-zh`,
                                        )
                                      }
                                    >
                                      <span>{item.question.zh}</span>
                                    </button>

                                    <div className="question-actions">
                                      <button
                                        type="button"
                                        className="answer-toggle"
                                        onClick={() => {
                                          setRevealedAnswers((previous) =>
                                            toggleInSet(previous, item.id),
                                          );
                                        }}
                                      >
                                        {answerOpen
                                          ? "Hide answers"
                                          : `Show ${item.answers.length} answer${
                                              item.answers.length > 1 ? "s" : ""
                                            }`}
                                      </button>

                                      {!dictationMode ? (
                                        <button
                                          type="button"
                                          className="ghost-button ghost-button-inline"
                                          onClick={() => {
                                            setDictationMode(true);
                                            startTransition(() => {
                                              setSelectedIds((previous) => {
                                                const next = new Set(previous);
                                                next.add(item.id);
                                                return next;
                                              });
                                            });
                                          }}
                                        >
                                          Add to dictation
                                        </button>
                                      ) : null}
                                    </div>

                                    {answerOpen ? (
                                      <div className="answer-list">
                                        {item.answers.map((answer, answerIndex) => {
                                          const activeKeyPrefix = `a-${item.id}-${answerIndex}`;
                                          const isBusy =
                                            player.loadingKey === `${activeKeyPrefix}-en` ||
                                            player.activeKey === `${activeKeyPrefix}-en`;

                                          return (
                                            <div
                                              key={`${item.id}-${answerIndex}`}
                                              className={isBusy ? "answer-card is-speaking" : "answer-card"}
                                            >
                                              <button
                                                type="button"
                                                className="line-button line-button-answer"
                                                onClick={() =>
                                                  void speakNow(
                                                    answerAudioPath(item.id, answerIndex, "en"),
                                                    `${activeKeyPrefix}-en`,
                                                  )
                                                }
                                              >
                                                <span>{answer.en}</span>
                                              </button>
                                              <button
                                                type="button"
                                                className="line-button line-button-answer-zh"
                                                onClick={() =>
                                                  void speakNow(
                                                    answerAudioPath(item.id, answerIndex, "zh"),
                                                    `${activeKeyPrefix}-zh`,
                                                  )
                                                }
                                              >
                                                <span>{answer.zh}</span>
                                              </button>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    ) : null}
                                  </article>
                                );
                              })}
                            </div>
                          ) : null}
                        </section>
                      );
                    })}
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>
      </main>
    </div>
  );
}
