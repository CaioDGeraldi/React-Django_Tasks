import {
  Card,
  DataList,
  Page,
  QuickEntry,
  Table,
  type DataListItem,
} from "@caiodgeraldi/goose";
import { usePage } from "@inertiajs/react";
import { useRef, useState, type ReactNode } from "react";
import { withAppLayout } from "../AppLayout";
import { dueText, ListName, priorityNames, shownDate, visit } from "../labels";
import { post } from "../post";
import type { ListColor, Priority, SharedProps, TaskRow } from "../types";

type EntryList = { id: number; name: string; color: ListColor };
type CreatedTask = TaskRow & { listId: number };
type Props = SharedProps & {
  lists: EntryList[];
  people: string[] | null;
  created: CreatedTask | null;
};
type Reading = { items: DataListItem[]; reason?: string };

const weekdays = [
  "segunda",
  "terca",
  "quarta",
  "quinta",
  "sexta",
  "sabado",
  "domingo",
];
const priorities: Record<string, Priority> = {
  "!alta": "high",
  "!media": "medium",
  "!baixa": "low",
};
const datePattern = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/;
const timePattern = /^([01]?\d|2[0-3])(?:h|:([0-5]\d))$/;
const dayLength = 86_400_000;

const withoutAccents = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase();

const listKey = (name: string) => withoutAccents(name).replace(/[\s-]/g, "");

const isoDate = (day: Date) => day.toISOString().slice(0, 10);

function entryDate(word: string, today: Date): string | null | false {
  const later = (days: number) =>
    isoDate(new Date(today.getTime() + days * dayLength));
  if (word === "hoje") return later(0);
  if (word === "amanha") return later(1);
  const weekday = weekdays.indexOf(word.replace(/-feira$/, ""));
  if (weekday >= 0) {
    const todayWeekday = (today.getUTCDay() + 6) % 7;
    return later(((((weekday - todayWeekday - 1) % 7) + 7) % 7) + 1);
  }
  const match = datePattern.exec(word);
  if (!match) return false;
  const [day, month] = [Number(match[1]), Number(match[2])];
  const passed =
    month * 100 + day < (today.getUTCMonth() + 1) * 100 + today.getUTCDate();
  const year = match[3]
    ? Number(match[3])
    : today.getUTCFullYear() + (passed ? 1 : 0);
  const found = new Date(Date.UTC(year, month - 1, day));
  const exists =
    found.getUTCFullYear() === year &&
    found.getUTCMonth() === month - 1 &&
    found.getUTCDate() === day;
  return exists ? isoDate(found) : null;
}

function Source({ value, source }: { value: ReactNode; source?: string }) {
  return (
    <>
      {value}
      {source && <span className="row-support"> “{source}”</span>}
    </>
  );
}

function read(
  text: string,
  lists: EntryList[],
  people: string[] | null,
  todayIso: string,
  lastListId?: number,
): Reading {
  const today = new Date(`${todayIso}T00:00:00Z`);
  const dates: [string, string | null][] = [];
  const times: [string, string][] = [];
  const chosenPriorities: [string, Priority][] = [];
  const listWords: string[] = [];
  const personWords: string[] = [];
  const words: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const key = withoutAccents(word);
    const day = entryDate(key, today);
    const time = timePattern.exec(key);
    if (day !== false) dates.push([word, day]);
    else if (time)
      times.push([word, `${time[1].padStart(2, "0")}:${time[2] ?? "00"}`]);
    else if (Object.hasOwn(priorities, key))
      chosenPriorities.push([word, priorities[key]]);
    else if (key.startsWith("#") && key.length > 1)
      listWords.push(word.slice(1));
    else if (key.startsWith("@") && key.length > 1 && people)
      personWords.push(word.slice(1));
    else words.push(word);
  }
  const title = words.join(" ");
  const listName = listWords[0];
  const matching = listName
    ? lists.filter(({ name }) => listKey(name) === listKey(listName))
    : [lists.find(({ id }) => id === lastListId) ?? lists[0]];
  const editors = new Map(
    (people ?? []).map((name) => [withoutAccents(name), name]),
  );
  const outsider = personWords.find(
    (name) => !editors.has(withoutAccents(name)),
  );
  const badDate = dates.find(([, day]) => day === null)?.[0];
  const reasons: [boolean, string][] = [
    [!title, "Escreva o que é a tarefa."],
    [dates.length > 1, "Deixe só uma data."],
    [times.length > 1, "Deixe só um horário."],
    [chosenPriorities.length > 1, "Deixe só uma prioridade."],
    [listWords.length > 1, "Deixe só uma lista."],
    [matching.length === 0, `Não há lista ${listName} neste espaço.`],
    [
      matching.length > 1,
      `Há duas listas ${listName}. Renomeie uma em Parâmetros.`,
    ],
    [
      outsider !== undefined,
      `${outsider} não pode ser responsável neste espaço.`,
    ],
    [badDate !== undefined, `Confira a data ${badDate}.`],
  ];
  const due = dates[0]?.[1] ?? (times.length ? todayIso : null);
  const assignees = [
    ...new Set(
      personWords.flatMap((name) => editors.get(withoutAccents(name)) ?? []),
    ),
  ];
  const items: (DataListItem | false)[] = [
    !!title && { label: "Título", value: title },
    matching.length === 1 && {
      label: "Lista",
      value: (
        <Source
          value={<ListName name={matching[0].name} color={matching[0].color} />}
          source={listName && `#${listName}`}
        />
      ),
    },
    !!due && {
      label: "Vencimento",
      value: <Source value={shownDate(due)} source={dates[0]?.[0]} />,
    },
    times.length > 0 && {
      label: "Horário",
      value: <Source value={times[0][1]} source={times[0][0]} />,
    },
    chosenPriorities.length > 0 && {
      label: "Prioridade",
      value: (
        <Source
          value={priorityNames[chosenPriorities[0][1]]}
          source={chosenPriorities[0][0]}
        />
      ),
    },
    assignees.length > 0 && {
      label: "Responsáveis",
      value: (
        <Source
          value={assignees.join(", ")}
          source={personWords.map((name) => `@${name}`).join(" ")}
        />
      ),
    },
  ];
  return {
    items: items.filter((item) => item !== false),
    reason: reasons.find(([blocked]) => blocked)?.[1],
  };
}

export default function Entry() {
  const { lists, people, today } = usePage<Props>().props;
  const [text, setText] = useState("");
  const [refusal, setRefusal] = useState<string>();
  const [createdNow, setCreatedNow] = useState<CreatedTask[]>([]);
  const lastListOfVisit = useRef(
    Promise.resolve<number | undefined>(undefined),
  );
  const reading = text.trim()
    ? read(text, lists, people, today, createdNow[0]?.listId)
    : undefined;

  function create(sent: string) {
    const previous = lastListOfVisit.current;
    const task = previous.then(async (listId) => {
      const props = await post("/central/criar", {
        text: sent,
        list: listId ?? null,
      }).catch((errors?: Record<string, string>) => {
        setRefusal(errors?.entry);
        throw errors;
      });
      return props.created as CreatedTask;
    });
    lastListOfVisit.current = task.then(
      ({ listId }) => listId,
      () => previous,
    );
    return task.then((created) => {
      setCreatedNow((current) => [created, ...current]);
      return `Tarefa ${created.title} criada em ${created.listName}.`;
    });
  }

  const markers = [
    {
      label: "Exemplo",
      value: `Revisar contrato amanhã 14h !alta #trabalho${people ? " @ana" : ""}`,
    },
    { label: "Data", value: "amanhã, sexta, 25/12" },
    { label: "Horário", value: "14h, 14:30" },
    { label: "Prioridade", value: "!alta, !media, !baixa" },
    { label: "Lista", value: "#trabalho" },
    ...(people ? [{ label: "Responsável", value: "@ana" }] : []),
  ];

  return (
    <Page
      title="Central de Entrada"
      asideLabel="Como escrever"
      asideAfterFirstBlock
      aside={
        <Card title="Como escrever" headingLevel={2}>
          <DataList items={markers} />
        </Card>
      }
    >
      <QuickEntry
        id="entry-text"
        label="Nova tarefa"
        help="Pressione Enter para criar."
        maxLength={200}
        onTextChange={setText}
        onSubmit={create}
        preview={reading && <DataList items={reading.items} />}
        blockedReason={reading?.reason}
        failureMessage={
          refusal ??
          "A tarefa não foi criada. Confira a conexão e tente de novo."
        }
      />
      {createdNow.length > 0 && (
        <Card title="Criadas agora" headingLevel={2}>
          <Table
            label="Criadas agora"
            itemName={{ one: "tarefa", other: "tarefas" }}
            rows={createdNow}
            rowId={({ id }) => String(id)}
            nameColumn={{
              id: "title",
              label: "Título",
              value: ({ title }) => title,
              link: ({ id }) => visit(`/tarefas/${id}`),
            }}
            columns={[
              {
                id: "due",
                label: "Vencimento",
                value: ({ dueDate, dueTime }) => dueText(dueDate, dueTime),
              },
              {
                id: "list",
                label: "Lista",
                value: ({ listName, listColor }) => (
                  <ListName name={listName} color={listColor} />
                ),
              },
            ]}
            emptyState={{
              title: "Nenhuma tarefa criada agora",
              headingLevel: 3,
            }}
          />
        </Card>
      )}
    </Page>
  );
}

Entry.layout = withAppLayout;
