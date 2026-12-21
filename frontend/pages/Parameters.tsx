import { Card, Page } from "@caiodgeraldi/goose";
import { Link, usePage } from "@inertiajs/react";
import { withAppLayout } from "../AppLayout";
import type { SharedProps, SpaceInfo } from "../types";

type Props = SharedProps & { space: SpaceInfo; onlyLists: boolean };

export default function Parameters() {
  const { space, onlyLists } = usePage<Props>().props;
  const base = `/espacos/${space.id}/parametros`;
  const settings = [
    {
      href: `${base}/situacoes`,
      name: "Situações",
      support: "A ordem das situações e quais concluem a tarefa.",
    },
    {
      href: `${base}/listas`,
      name: "Listas",
      support: "Onde cada tarefa fica, com nome e cor.",
    },
    {
      href: `${base}/campos`,
      name: "Campos da tarefa",
      support: "Local, duração e etiquetas na tarefa e na busca.",
    },
  ].filter(({ href }) => !onlyLists || href === `${base}/listas`);
  return (
    <Page title="Parâmetros">
      <Card title="Tarefas" headingLevel={2}>
        <ul className="row-list">
          {settings.map(({ href, name, support }) => (
            <li key={href}>
              <div className="row-name">
                <Link href={href}>{name}</Link>
                <span className="row-support">{support}</span>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  );
}

Parameters.layout = withAppLayout;
