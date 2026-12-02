// Вкладка «Git» (только просмотр): ветки, история с графом и коммиты.

export interface GitCommitInfo {
  hash: string;
  /** Родители: первый — основная линия, остальные — влитые ветки. */
  parents: string[];
  subject: string;
  author: string;
  /** ISO-время автора. */
  at: string;
  /** Ветки и теги на этом коммите: main, origin/main, tag: v1.0. */
  refs: string[];
}

export interface GitBranchInfo {
  name: string;
  remote: boolean;
  /** Последний коммит. */
  hash: string;
  at: string;
  /** Насколько впереди и позади основной ветки; нет — это и есть основная или считать не с чем. */
  ahead?: number;
  behind?: number;
  /** Ветка прогона PurpleFlow: id и название задачи. */
  run?: { id: string; title: string };
}

/** Ветка рабочей копии и её связь с удалённой: строка над «Изменениями» в чате. */
export interface ChatGitStatus {
  /** null — detached HEAD. */
  branch: string | null;
  /** origin/…; null — ветки на удалённом нет. */
  upstream: string | null;
  ahead: number;
  behind: number;
  /** У репозитория есть git remote. */
  remote: boolean;
  /** Последний коммит; null — коммитов нет. */
  lastCommit?: { hash: string; subject: string; message: string } | null;
  /** null — последний коммит можно дополнить или отменить; иначе почему нельзя. */
  rewrite?: string | null;
  /** Отложенные изменения (git stash), сверху новые. */
  stashes?: { hash: string; message: string; at: string }[];
  /** PR текущей ветки, открытый из чата. */
  pr?: { url: string; number: number } | null;
}

/** Что нужно для PR из «Изменений»: можно ли, в какую ветку, черновик названия и описания. */
export interface ChatPrDraft {
  /** null — можно; иначе почему нет (нет провайдера, ветка — основная…). */
  reason: string | null;
  branch: string | null;
  base: string;
  /** Ветки, в которые можно открыть: основная первой. */
  bases: string[];
  title: string;
  body: string;
  existing: { url: string; number: number } | null;
}

export interface GitGraph {
  /** Ветка в рабочей копии; нет — detached HEAD. */
  current: string | null;
  head: string;
  /** С чем сравниваются ветки: main, master или текущая. */
  base: string | null;
  branches: GitBranchInfo[];
  /** Сверху новые, в порядке, пригодном для графа (родители ниже детей). */
  commits: GitCommitInfo[];
  /** Показаны не все коммиты. */
  more: boolean;
}
