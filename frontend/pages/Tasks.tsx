import {
  Card,
  ConfirmDialog,
  Disclosure,
  EmptyState,
  Form,
  Guidance,
  Modal,
  Page,
  QuickEntry,
  RadioField,
  SearchFilters,
  TextField,
  Tutorial,
  type MenuAction,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useEffect, useState } from "react";
import { withAppLayout } from "../AppLayout";
import { post } from "../post";
import { TaskRows } from "../TaskRows";
import { TaskSheet } from "../TaskSheet";
import type { ListColor, SharedProps, TaskDetail, TaskSummary } from "../types";

type ListInfo = {
  id: number;
  name: string;
  color: ListColor;
  taskCount: number;
};

type Props = SharedProps & {
  title: string;
  kind: "today" | "important" | "planned" | "all" | "list";
  pending: TaskSummary[];
  completed: TaskSummary[];
  task: TaskDetail | null;
  query?: string;
  list?: ListInfo;
  colors?: { value: ListColor; label: string }[];
};

const emptyStates = {
  today: { title: "Nada para hoje" },
  important: {
    title: "Nada importante",
    description: "Abra uma tarefa e escolha a prioridade alta.",
  },
  planned: {
    title: "Nada planejado",
    description: "Abra uma tarefa e escolha o vencimento.",
  },
  all: {
    title: "Nenhuma tarefa",
    description: "Abra uma lista no menu e digite a primeira tarefa.",
  },
  list: { title: "Nenhuma tarefa ainda" },
};

const tutorialSteps = [
  {
    target: "new-task",
    title: "Adicione",
    text: "Digite a tarefa e pressione Enter.",
  },
  {
    target: "first-task",
    title: "Conclua",
    text: "Marque a caixa quando terminar.",
  },
  {
    target: "first-task-link",
    title: "Abra",
    text: "Entre na tarefa para pôr data, prioridade e etapas.",
  },
];

export default function Tasks() {
  const {
    title,
    kind,
    pending,
    completed,
    task,
    query,
    list,
    colors,
    errors,
    preferences,
  } = usePage<Props>().props;
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tutorialStep, setTutorialStep] = useState<number>();

  const secondaryActions: MenuAction[] = list
    ? [
        { label: "Editar lista", onClick: () => setEditing(true) },
        { label: "Ver tutorial", onClick: () => setTutorialStep(0) },
        {
          label: "Excluir lista",
          variant: "danger",
          onClick: () => setDeleting(true),
        },
      ]
    : [];

  const empty = pending.length === 0 && completed.length === 0;

  return (
    <Page title={title} secondaryActions={secondaryActions}>
      <div className="stack">
        {kind === "today" && (
          <Guidance
            title="Como começar"
            mode={preferences.guidanceMode}
            completions={preferences.completions}
          >
            <p>Crie uma lista em Listas, no menu.</p>
          </Guidance>
        )}
        {list && (
          <QuickEntry
            id="new-task"
            label="Nova tarefa"
            help="Pressione Enter para adicionar."
            maxLength={200}
            error={task ? undefined : errors.title}
            onSubmit={(text) =>
              post(`/listas/${list.id}/tarefas`, { title: text })
            }
          />
        )}
        {kind === "all" && <Search query={query ?? ""} />}
        <Card>
          {empty && query ? (
            <EmptyState
              title="Nada encontrado"
              headingLevel={2}
              action={{
                label: "Limpar busca",
                onClick: () => router.get("/todas"),
              }}
            />
          ) : pending.length === 0 ? (
            <EmptyState
              {...(completed.length
                ? { title: "Tudo concluído" }
                : emptyStates[kind])}
              headingLevel={2}
              action={
                kind !== "list" && kind !== "all"
                  ? { label: "Ver todas", href: "/todas" }
                  : undefined
              }
            />
          ) : (
            <TaskRows
              tasks={pending}
              showList={kind !== "list"}
              tutorialTargets={Boolean(list)}
            />
          )}
          {completed.length > 0 && (
            <Disclosure title={`Concluídas (${completed.length})`}>
              <TaskRows tasks={completed} showList={kind !== "list"} />
            </Disclosure>
          )}
        </Card>
      </div>
      {list && colors && (
        <ListModal
          list={list}
          colors={colors}
          open={editing}
          onClose={() => setEditing(false)}
        />
      )}
      {list && (
        <ConfirmDialog
          open={deleting}
          onClose={() => setDeleting(false)}
          title="Excluir lista?"
          confirmAction={{
            label: "Excluir lista",
            onClick: () => router.post(`/listas/${list.id}/excluir`),
          }}
        >
          <p>
            {list.taskCount === 0
              ? `“${list.name}” será excluída.`
              : `“${list.name}” e ${list.taskCount === 1 ? "a tarefa dela serão excluídas" : `as ${list.taskCount} tarefas dela serão excluídas`}.`}
          </p>
        </ConfirmDialog>
      )}
      {list && (
        <Tutorial
          steps={tutorialSteps}
          step={tutorialStep}
          onStepChange={setTutorialStep}
        />
      )}
      <TaskSheet task={task} />
    </Page>
  );
}

function Search({ query }: { query: string }) {
  const [text, setText] = useState(query);
  useEffect(() => {
    if (text.trim() === query) return;
    const timer = setTimeout(
      () =>
        router.get("/todas", text.trim() ? { busca: text.trim() } : {}, {
          preserveState: true,
          replace: true,
        }),
      300,
    );
    return () => clearTimeout(timer);
  }, [text, query]);
  return (
    <SearchFilters
      label="Pesquisar tarefas"
      query={text}
      onQueryChange={setText}
    />
  );
}

function ListModal({
  list,
  colors,
  open,
  onClose,
}: {
  list: ListInfo;
  colors: { value: ListColor; label: string }[];
  open: boolean;
  onClose: () => void;
}) {
  const { errors } = usePage<SharedProps>().props;
  const [name, setName] = useState(list.name);
  const [color, setColor] = useState<string>(list.color);
  const changed = name !== list.name || color !== list.color;
  return (
    <Modal
      title="Editar lista"
      open={open}
      onClose={onClose}
      unsavedChanges={changed}
      primaryAction={{
        label: "Salvar lista",
        type: "submit",
        form: "list-form",
      }}
    >
      <Form
        id="list-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          post(`/listas/${list.id}/salvar`, { name, color }).then(
            onClose,
            () => {},
          );
        }}
      >
        <TextField
          id="list-name"
          label="Nome"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
        />
        <RadioField
          id="list-color"
          label="Cor"
          name="color"
          options={colors}
          value={color}
          onChange={(event) => setColor(event.target.value)}
          error={errors.color}
        />
      </Form>
    </Modal>
  );
}

Tasks.layout = withAppLayout;
