import { Card, EmptyState, Page, QuickEntry } from "@caiodgeraldi/goose";
import { Link, usePage } from "@inertiajs/react";
import { withAppLayout } from "../AppLayout";
import { post } from "../post";
import type { SharedProps } from "../types";

type Props = SharedProps & {
  space: { id: number; name: string };
  lists: { id: number; name: string; taskCount: number }[];
};

const countText = (count: number) =>
  count === 1 ? "1 tarefa" : `${count} tarefas`;

export default function Lists() {
  const { space, lists, errors } = usePage<Props>().props;
  return (
    <Page title="Listas">
      <div className="stack">
        <QuickEntry
          id="new-list"
          label="Nova lista"
          help="Pressione Enter para criar."
          maxLength={60}
          error={errors.name}
          onSubmit={(name) =>
            post(`/espacos/${space.id}/listas/criar`, { name, color: "amber" })
          }
        />
        <Card>
          {lists.length === 0 ? (
            <EmptyState title="Nenhuma lista ainda" headingLevel={2} />
          ) : (
            <ul className="row-list">
              {lists.map((list) => (
                <li key={list.id}>
                  <span className="row-name">
                    <Link href={`/listas/${list.id}`}>{list.name}</Link>
                    <span className="row-support">
                      {countText(list.taskCount)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Page>
  );
}

Lists.layout = withAppLayout;
