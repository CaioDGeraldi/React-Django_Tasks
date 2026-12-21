export type ListColor =
  "amber" | "green" | "blue" | "pink" | "lilac" | "orange";

export type MenuSpace = {
  id: number;
  name: string;
  isOwner: boolean;
  lists: { id: number; name: string; color: ListColor }[];
};

export type Preferences = {
  theme: "system" | "light" | "dark";
  textSize: "87.5" | "100" | "112.5" | "125" | "140";
  colorVision: "default" | "protan-deutan" | "tritan";
  guidanceMode: "adaptive" | "guided" | "compact";
  completions: string[];
  menuCollapsed: boolean;
};

export type SharedProps = {
  errors: Record<string, string>;
  today: string;
  user?: { name: string };
  spaces: MenuSpace[];
  preferences: Preferences;
};

export type TaskSummary = {
  id: number;
  title: string;
  done: boolean;
  listId: number;
  listName: string;
  priority: "none" | "low" | "medium" | "high";
  dueDate: string | null;
  dueTime: string | null;
  overdue: boolean;
};

export type TaskDetail = {
  id: number;
  title: string;
  statusId: number;
  priority: TaskSummary["priority"];
  dueDate: string | null;
  dueTime: string | null;
  startDate: string | null;
  notes: string;
  statuses: { id: number; name: string }[];
  steps: { id: number; title: string; done: boolean }[];
  location?: string;
  duration?: { hours: number | ""; minutes: number | "" };
  tags?: string;
};
