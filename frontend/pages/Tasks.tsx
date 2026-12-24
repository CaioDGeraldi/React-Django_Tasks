import {
  AllCaughtUpIllustration,
  Banner,
  Board,
  Card,
  DateField,
  EmptyCalendarIllustration,
  EmptyListIllustration,
  EventCalendar,
  ExplainIllustration,
  Page,
  SearchFilters,
  SelectField,
  Table,
  Tabs,
  TextField,
  Tutorial,
} from "@caiodgeraldi/goose";
import { Link, router, usePage } from "@inertiajs/react";
import { useEffect, useState } from "react";
import { withAppLayout } from "../AppLayout";
import { FormModal, useErrors, useFormValues } from "../FormModal";
import { dueText, ListName, priorityNames, priorityOptions } from "../labels";
import { post } from "../post";
import type { Option, SharedProps, TaskRow } from "../types";

type Filters = Record<
  "busca" | "lista" | "situacao" | "prioridade" | "vencimento" | "responsavel",
  string
>;

type BoardColumnRow = { id: string; title: string; completes: boolean };

type BoardCardRow = TaskRow & { statusId: string };

type Props = SharedProps & {
  view: "table" | "calendar" | "board";
  filters: Filters;
  lists: Option[];
  statuses: Option[];
  hasTasks: boolean;
  canEdit: boolean;
  people: Option[] | null;
  tasks?: TaskRow[];
  month?: string;
  events?: {
    id: string;
    title: string;
    start: string;
    end: string | null;
    time: string;
  }[];
  columns?: BoardColumnRow[];
  cards?: BoardCardRow[];
  canMoveColumns?: boolean;
};

const rowsPerPage = 10;

const tutorialSteps = [
  {
    target: "create-task",
    title: "Crie",
    text: "Dê um título e, se quiser, a lista, o vencimento e a prioridade.",
  },
  {
    target: "task-filters",
    title: "Filtre",
    text: "Busque pelo título e filtre por lista, situação, prioridade e vencimento.",
  },
  {
    target: "task-views",
    title: "Troque de aba",
    text: "Veja as mesmas tarefas em tabela, no calendário ou no quadro.",
  },
  {
    target: "task-results",
    title: "Abra",
    text: "Entre na tarefa para pôr datas, anotações e etapas.",
  },
];

function address(params: Record<string, string>) {
  const search = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value),
  ).toString();
  return search ? `/tarefas?${search}` : "/tarefas";
}

export default function Tasks() {
  const {
    view,
    filters,
    lists,
    statuses,
    hasTasks,
    canEdit,
    people,
    tasks,
    month,
    events,
    columns,
    cards,
    canMoveColumns,
  } = usePage<Props>().props;
  const [creating, setCreating] = useState(false);
  const [tutorialStep, setTutorialStep] = useState<number>();
  const [page, setPage] = useState(1);
  const calendar = view === "calendar";
  const board = view === "board";
  const tableHref = address(filters);
  const calendarHref = address({ ...filters, visao: "calendario" });
  const boardHref = address({ ...filters, visao: "quadro" });

  function filter(changes: Partial<Filters>) {
    setPage(1);
    router.get(
      address({
        ...filters,
        ...changes,
        ...(calendar ? { visao: "calendario", mes: month ?? "" } : {}),
        ...(board ? { visao: "quadro" } : {}),
      }),
      {},
      { preserveState: true, preserveScroll: true, replace: true },
    );
  }

  return (
    <Page
      title="Tarefas"
      primaryAction={
        canEdit
          ? {
              id: "create-task",
              label: "Criar tarefa",
              icon: "add",
              onClick: () => setCreating(true),
            }
          : undefined
      }
      secondaryActions={[
        {
          label: "Ver tutorial",
          icon: "tutorial",
          onClick: () => setTutorialStep(0),
        },
      ]}
    >
      <div id="task-views">
        <Tabs
          label="Visões"
          tabs={[
            { label: "Tabela", href: tableHref },
            { label: "Calendário", href: calendarHref },
            { label: "Quadro", href: boardHref },
          ]}
          current={calendar ? calendarHref : board ? boardHref : tableHref}
        />
      </div>
      <Card>
        {hasTasks && (
          <div id="task-filters">
            <Filters
              filters={filters}
              lists={lists}
              statuses={board ? null : statuses}
              people={people}
              onChange={filter}
            />
          </div>
        )}
        <div id="task-results">
          {calendar ? (
            <TaskCalendar month={month ?? ""} events={events ?? []} />
          ) : board ? (
            <TaskBoard
              columns={columns ?? []}
              cards={cards ?? []}
              canEdit={canEdit}
              canMoveColumns={canMoveColumns ?? false}
              people={people}
              completedHref={address({ ...filters, situacao: "concluidas" })}
            />
          ) : (
            <TaskTable
              tasks={tasks ?? []}
              statuses={statuses}
              hasTasks={hasTasks}
              canEdit={canEdit}
              people={people}
              filtered={Object.values(filters).some(Boolean)}
              page={page}
              onPageChange={setPage}
              onClearFilters={() =>
                filter({
                  busca: "",
                  lista: "",
                  situacao: "",
                  prioridade: "",
                  vencimento: "",
                  responsavel: "",
                })
              }
            />
          )}
        </div>
      </Card>
      {creating && (
        <CreateTaskModal lists={lists} onClose={() => setCreating(false)} />
      )}
      <Tutorial
        steps={tutorialSteps
          .filter(({ target }) => canEdit || target !== "create-task")
          .map((step, index) =>
            index === 0 ? { ...step, illustration: ExplainIllustration } : step,
          )}
        step={tutorialStep}
        onStepChange={setTutorialStep}
      />
    </Page>
  );
}

function Filters({
  filters,
  lists,
  statuses,
  people,
  onChange,
}: {
  filters: Filters;
  lists: Option[];
  statuses: Option[] | null;
  people: Option[] | null;
  onChange: (changes: Partial<Filters>) => void;
}) {
  const [query, setQuery] = useState(filters.busca);
  useEffect(() => {
    if (query.trim() === filters.busca) return;
    const timer = setTimeout(() => onChange({ busca: query.trim() }), 300);
    return () => clearTimeout(timer);
  }, [query, filters.busca, onChange]);
  const select =
    (field: keyof Filters) => (event: { target: { value: string } }) =>
      onChange({ [field]: event.target.value });
  const shownFilters = [
    "lista",
    ...(statuses ? (["situacao"] as const) : []),
    "prioridade",
    "vencimento",
    "responsavel",
  ] as const;
  const active = shownFilters
    .map((field) => filters[field])
    .filter(Boolean).length;

  return (
    <SearchFilters
      label="Buscar tarefas"
      query={query}
      onQueryChange={setQuery}
      activeFilters={active}
      onClearFilters={() =>
        onChange(Object.fromEntries(shownFilters.map((field) => [field, ""])))
      }
    >
      <SelectField
        id="filter-list"
        label="Lista"
        width="half"
        placeholder="Todas"
        value={filters.lista}
        onChange={select("lista")}
        options={lists}
      />
      {statuses && (
        <SelectField
          id="filter-status"
          label="Situação"
          width="half"
          value={filters.situacao}
          onChange={select("situacao")}
          options={[
            { value: "", label: "Pendentes" },
            { value: "concluidas", label: "Concluídas" },
            { value: "todas", label: "Todas" },
            ...statuses,
          ]}
        />
      )}
      <SelectField
        id="filter-priority"
        label="Prioridade"
        width="half"
        placeholder="Todas"
        value={filters.prioridade}
        onChange={select("prioridade")}
        options={[
          { value: "alta", label: "Alta" },
          { value: "media", label: "Média" },
          { value: "baixa", label: "Baixa" },
          { value: "nenhuma", label: "Nenhuma" },
        ]}
      />
      <SelectField
        id="filter-due"
        label="Vencimento"
        width="half"
        placeholder="Todos"
        value={filters.vencimento}
        onChange={select("vencimento")}
        options={[
          { value: "atrasadas", label: "Atrasadas" },
          { value: "hoje", label: "Hoje" },
          { value: "com-data", label: "Com data" },
          { value: "sem-data", label: "Sem data" },
        ]}
      />
      {people && (
        <SelectField
          id="filter-assignee"
          label="Responsável"
          width="half"
          placeholder="Todos"
          value={filters.responsavel}
          onChange={select("responsavel")}
          options={people}
        />
      )}
    </SearchFilters>
  );
}

function TaskTable({
  tasks,
  statuses,
  hasTasks,
  canEdit,
  people,
  filtered,
  page,
  onPageChange,
  onClearFilters,
}: {
  tasks: TaskRow[];
  statuses: Option[];
  hasTasks: boolean;
  canEdit: boolean;
  people: Option[] | null;
  filtered: boolean;
  page: number;
  onPageChange: (page: number) => void;
  onClearFilters: () => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [moving, setMoving] = useState(false);
  const lastPage = Math.max(1, Math.ceil(tasks.length / rowsPerPage));
  const shownPage = Math.min(page, lastPage);

  return (
    <>
      <Table
        label="Tarefas"
        itemName={{ one: "tarefa", other: "tarefas" }}
        rows={tasks.slice(
          (shownPage - 1) * rowsPerPage,
          shownPage * rowsPerPage,
        )}
        rowId={({ id }) => String(id)}
        nameColumn={{
          id: "title",
          label: "Título",
          value: ({ title }) => title,
          link: ({ id }) => ({ href: `/tarefas/${id}` }),
        }}
        columns={[
          {
            id: "list",
            label: "Lista",
            value: ({ listName, listColor }) => (
              <ListName name={listName} color={listColor} />
            ),
          },
          {
            id: "due",
            label: "Vencimento",
            value: ({ dueDate, dueTime, overdue }) => (
              <span className="due">
                {overdue && <span className="task-overdue">Atrasada</span>}
                {dueText(dueDate, dueTime)}
              </span>
            ),
          },
          { id: "status", label: "Situação", value: (t) => t.statusName },
          {
            id: "priority",
            label: "Prioridade",
            value: ({ priority }) => priorityNames[priority],
          },
          ...(people
            ? [
                {
                  id: "assignees",
                  label: "Responsáveis",
                  value: ({ assignees }: TaskRow) =>
                    assignees || "Sem responsáveis",
                },
              ]
            : []),
        ]}
        pagination={{
          page: shownPage,
          total: tasks.length,
          onPageChange,
        }}
        selection={
          canEdit
            ? {
                selectedIds,
                onChange: setSelectedIds,
                actions: [
                  {
                    label: "Concluir",
                    icon: "complete",
                    onClick: () =>
                      void post("/tarefas/concluir", { ids: selectedIds }).then(
                        () => setSelectedIds([]),
                        () => {},
                      ),
                  },
                  {
                    label: "Mover para",
                    icon: "move",
                    onClick: () => setMoving(true),
                  },
                ],
              }
            : undefined
        }
        emptyState={
          hasTasks
            ? {
                title: "Nenhuma tarefa pendente",
                illustration: AllCaughtUpIllustration,
                action: {
                  label: "Ver concluídas",
                  href: "/tarefas?situacao=concluidas",
                },
              }
            : {
                title: "Você ainda não tem tarefas",
                illustration: EmptyListIllustration,
              }
        }
        activeFilter={filtered ? { onClear: onClearFilters } : undefined}
      />
      {moving && (
        <MoveModal
          ids={selectedIds}
          statuses={statuses}
          onClose={() => setMoving(false)}
          onMoved={() => setSelectedIds([])}
        />
      )}
    </>
  );
}

function MoveModal({
  ids,
  statuses,
  onClose,
  onMoved,
}: {
  ids: string[];
  statuses: Option[];
  onClose: () => void;
  onMoved: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({ status: "" });
  return (
    <FormModal
      id="move-form"
      title="Mover para"
      submitLabel="Mover tarefas"
      url="/tarefas/mover"
      data={{ ids, status: values.status }}
      changed={changed}
      onClose={onClose}
      onSaved={onMoved}
    >
      <SelectField
        id="move-status"
        label="Situação"
        placeholder="Escolha a situação"
        value={values.status}
        onChange={text("status")}
        options={statuses}
        error={errors.move_status}
      />
    </FormModal>
  );
}

function TaskBoard({
  columns,
  cards,
  canEdit,
  canMoveColumns,
  people,
  completedHref,
}: {
  columns: BoardColumnRow[];
  cards: BoardCardRow[];
  canEdit: boolean;
  canMoveColumns: boolean;
  people: Option[] | null;
  completedHref: string;
}) {
  const [refusal, setRefusal] = useState<string>();

  function send(
    url: string,
    data: { status?: string; after: string },
    failure: string,
  ) {
    const fail = () => {
      setRefusal(failure);
      return false;
    };
    setRefusal(undefined);
    router.post(url, data, {
      preserveState: true,
      preserveScroll: true,
      onSuccess: (page) => {
        if (Object.keys(page.props.errors ?? {}).length) fail();
      },
      onHttpException: fail,
      onNetworkError: fail,
    });
  }

  function moveCard(cardId: string, columnId: string, index: number) {
    const others = cards.filter(
      (card) => card.statusId === columnId && String(card.id) !== cardId,
    );
    send(
      `/tarefas/${cardId}/quadro`,
      { status: columnId, after: index ? String(others[index - 1].id) : "" },
      "A tarefa não foi movida.",
    );
  }

  function moveColumn(columnId: string, index: number) {
    const others = columns.filter(({ id }) => id !== columnId);
    send(
      `/situacoes/${columnId}/mover`,
      { after: index ? others[index - 1].id : "" },
      "A coluna não foi movida.",
    );
  }

  return (
    <div className="stack">
      {refusal && (
        <Banner
          tone="danger"
          title={refusal}
          onDismiss={() => setRefusal(undefined)}
        />
      )}
      <Board
        label="Tarefas por situação"
        headingLevel={2}
        columns={columns.map(({ id, title, completes }) => ({
          id,
          title,
          footer: completes && (
            <span>
              Concluídas há mais tempo estão na{" "}
              <Link href={completedHref}>Tabela</Link>.
            </span>
          ),
        }))}
        cards={cards.map((card) => ({
          id: String(card.id),
          columnId: card.statusId,
          title: card.title,
          link: { href: `/tarefas/${card.id}` },
          content: (
            <span className="row-name">
              <ListName name={card.listName} color={card.listColor} />
              <span className="due">
                {card.overdue && <span className="task-overdue">Atrasada</span>}
                {dueText(card.dueDate, card.dueTime)}
              </span>
              {card.priority !== "none" && (
                <span>
                  Prioridade {priorityNames[card.priority].toLowerCase()}
                </span>
              )}
              {people && <span>{card.assignees || "Sem responsáveis"}</span>}
            </span>
          ),
        }))}
        readOnly={!canEdit}
        onMove={canEdit ? moveCard : undefined}
        onMoveColumn={canEdit && canMoveColumns ? moveColumn : undefined}
      />
    </div>
  );
}

function TaskCalendar({
  month,
  events,
}: {
  month: string;
  events: NonNullable<Props["events"]>;
}) {
  const { today, filters } = usePage<Props>().props;
  const [loading, setLoading] = useState(false);

  function changeMonth(next: string) {
    setLoading(true);
    router.get(
      address({ ...filters, visao: "calendario", mes: next }),
      {},
      {
        preserveState: true,
        preserveScroll: true,
        replace: true,
        onFinish: () => setLoading(false),
      },
    );
  }

  return (
    <EventCalendar
      month={month}
      today={today}
      loading={loading}
      emptyMessage="Nenhuma tarefa neste mês"
      emptyIllustration={EmptyCalendarIllustration}
      onMonthChange={changeMonth}
      events={events.map(({ end, ...event }) => ({
        ...event,
        ...(end ? { end } : {}),
        link: { href: `/tarefas/${event.id}` },
      }))}
    />
  );
}

function CreateTaskModal({
  lists,
  onClose,
}: {
  lists: Option[];
  onClose: () => void;
}) {
  const { today } = usePage<SharedProps>().props;
  const errors = useErrors();
  const { values, changed, text, set } = useFormValues({
    title: "",
    task_list: lists[0]?.value ?? "",
    due_date: "",
    priority: "none",
  });
  return (
    <FormModal
      id="create-task-form"
      title="Criar tarefa"
      submitLabel="Criar tarefa"
      url="/tarefas/criar"
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <TextField
        id="create-title"
        label="Título"
        maxLength={200}
        value={values.title}
        onChange={text("title")}
        error={errors.title}
      />
      <SelectField
        id="create-list"
        label="Lista"
        value={values.task_list}
        onChange={text("task_list")}
        options={lists}
        error={errors.task_list}
      />
      <DateField
        id="create-due"
        label="Vencimento"
        optional
        today={today}
        value={values.due_date}
        onValueChange={set("due_date")}
        error={errors.due_date}
      />
      <SelectField
        id="create-priority"
        label="Prioridade"
        value={values.priority}
        onChange={text("priority")}
        options={priorityOptions}
        error={errors.priority}
      />
    </FormModal>
  );
}

Tasks.layout = withAppLayout;
