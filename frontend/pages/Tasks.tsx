import {
  Card,
  DateField,
  EmptyState,
  EventCalendar,
  Page,
  SearchFilters,
  SelectField,
  Table,
  Tabs,
  TextField,
  Tutorial,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useEffect, useState } from "react";
import { withAppLayout } from "../AppLayout";
import { FormModal, useErrors, useFormValues } from "../FormModal";
import {
  dueText,
  ListName,
  priorityNames,
  priorityOptions,
  visit,
} from "../labels";
import { post } from "../post";
import type { Option, SharedProps, TaskRow } from "../types";

type Filters = Record<
  "busca" | "lista" | "situacao" | "prioridade" | "vencimento" | "responsavel",
  string
>;

type Props = SharedProps & {
  view: "table" | "calendar";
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
    text: "Veja as mesmas tarefas em tabela ou no calendário do mês.",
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
  } = usePage<Props>().props;
  const [creating, setCreating] = useState(false);
  const [tutorialStep, setTutorialStep] = useState<number>();
  const [page, setPage] = useState(1);
  const calendar = view === "calendar";
  const tableHref = address(filters);
  const calendarHref = address({ ...filters, visao: "calendario" });

  function filter(changes: Partial<Filters>) {
    setPage(1);
    router.get(
      address({
        ...filters,
        ...changes,
        ...(calendar ? { visao: "calendario", mes: month ?? "" } : {}),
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
        { label: "Ver tutorial", onClick: () => setTutorialStep(0) },
      ]}
    >
      <div id="task-views">
        <Tabs
          label="Visões"
          tabs={[
            { label: "Tabela", href: tableHref },
            { label: "Calendário", href: calendarHref },
          ]}
          current={calendar ? calendarHref : tableHref}
        />
      </div>
      <Card>
        {hasTasks && (
          <div id="task-filters">
            <Filters
              filters={filters}
              lists={lists}
              statuses={statuses}
              people={people}
              onChange={filter}
            />
          </div>
        )}
        <div id="task-results">
          {calendar ? (
            <TaskCalendar month={month ?? ""} events={events ?? []} />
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
        steps={tutorialSteps.filter(
          ({ target }) => canEdit || target !== "create-task",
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
  statuses: Option[];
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
  const active = (
    ["lista", "situacao", "prioridade", "vencimento", "responsavel"] as const
  )
    .map((field) => filters[field])
    .filter(Boolean).length;

  return (
    <SearchFilters
      label="Buscar tarefas"
      query={query}
      onQueryChange={setQuery}
      activeFilters={active}
      onClearFilters={() =>
        onChange({
          lista: "",
          situacao: "",
          prioridade: "",
          vencimento: "",
          responsavel: "",
        })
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
          link: ({ id }) => visit(`/tarefas/${id}`),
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
                    icon: "selected",
                    onClick: () =>
                      void post("/tarefas/concluir", { ids: selectedIds }).then(
                        () => setSelectedIds([]),
                        () => {},
                      ),
                  },
                  { label: "Mover para", onClick: () => setMoving(true) },
                ],
              }
            : undefined
        }
        emptyState={
          hasTasks
            ? {
                title: "Nenhuma tarefa pendente",
                action: {
                  label: "Ver concluídas",
                  href: "/tarefas?situacao=concluidas",
                },
              }
            : { title: "Você ainda não tem tarefas" }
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
    <div className="stack">
      {events.length === 0 && !loading && (
        <EmptyState
          title="Nenhuma tarefa neste mês"
          description="Escolha o vencimento de uma tarefa para vê-la aqui."
          headingLevel={2}
        />
      )}
      <EventCalendar
        month={month}
        today={today}
        loading={loading}
        onMonthChange={changeMonth}
        events={events.map(({ end, ...event }) => ({
          ...event,
          ...(end ? { end } : {}),
          link: visit(`/tarefas/${event.id}`),
        }))}
      />
    </div>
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
