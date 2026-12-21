import { Card, Guidance, Page, Table } from "@caiodgeraldi/goose";
import { Link, usePage } from "@inertiajs/react";
import { withAppLayout } from "../AppLayout";
import { dueText, ListName, visit } from "../labels";
import type { SharedProps, TaskRow } from "../types";

type Props = SharedProps & {
  overdue: TaskRow[];
  dueToday: TaskRow[];
  important: TaskRow[];
};

function TaskGroup({
  title,
  tasks,
  empty,
  href,
  moreLabel,
}: {
  title: string;
  tasks: TaskRow[];
  empty: string;
  href: string;
  moreLabel: string;
}) {
  return (
    <Card title={title}>
      <Table
        label={title}
        itemName={{ one: "tarefa", other: "tarefas" }}
        rows={tasks}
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
        emptyState={{ title: empty, headingLevel: 3 }}
      />
      <div>
        <Link href={href} aria-label={moreLabel}>
          Ver todas
        </Link>
      </div>
    </Card>
  );
}

export default function Home() {
  const { overdue, dueToday, important, preferences } = usePage<Props>().props;
  return (
    <Page title="Início">
      <div className="stack">
        <Guidance
          title="Como começar"
          mode={preferences.guidanceMode}
          completions={preferences.completions}
        >
          <p>Crie uma tarefa em Tarefas e conclua quando terminar.</p>
        </Guidance>
        <TaskGroup
          title="Atrasadas"
          tasks={overdue}
          empty="Nenhuma tarefa atrasada"
          href="/tarefas?vencimento=atrasadas"
          moreLabel="Ver todas as atrasadas"
        />
        <TaskGroup
          title="Vencem hoje"
          tasks={dueToday}
          empty="Nenhuma tarefa vence hoje"
          href="/tarefas?vencimento=hoje"
          moreLabel="Ver todas que vencem hoje"
        />
        <TaskGroup
          title="Importantes"
          tasks={important}
          empty="Nenhuma tarefa importante"
          href="/tarefas?prioridade=alta"
          moreLabel="Ver todas as importantes"
        />
      </div>
    </Page>
  );
}

Home.layout = withAppLayout;
