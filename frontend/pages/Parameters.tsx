import { Card, Page } from "@caiodgeraldi/goose";
import { Link, usePage } from "@inertiajs/react";
import { withAppLayout } from "../AppLayout";
import type { SharedProps } from "../types";

type Props = SharedProps & { space: { id: number; name: string } };

export default function Parameters() {
  const { space } = usePage<Props>().props;
  const base = `/espacos/${space.id}/parametros`;
  return (
    <Page title="Parâmetros">
      <Card title="Tarefas" headingLevel={2}>
        <ul className="row-list">
          <li>
            <span className="row-name">
              <Link href={`${base}/situacoes`}>Situações</Link>
              <span className="row-support">
                A fazer, Feito e outras; e quais concluem a tarefa.
              </span>
            </span>
          </li>
          <li>
            <span className="row-name">
              <Link href={`${base}/campos`}>Campos da tarefa</Link>
              <span className="row-support">
                Local, duração e etiquetas no detalhe e na busca.
              </span>
            </span>
          </li>
        </ul>
      </Card>
    </Page>
  );
}

Parameters.layout = withAppLayout;
