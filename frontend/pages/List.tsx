import {
  Banner,
  Card,
  ConfirmDialog,
  DataList,
  Page,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { countText, EditButton, ListName, visit } from "../labels";
import type { ListColor, SharedProps, SpaceInfo } from "../types";
import { ListModal, type ColorOption } from "./Lists";

type Props = SharedProps & {
  space: SpaceInfo;
  colors: ColorOption[];
  list: {
    id: number;
    name: string;
    color: ListColor;
    colorName: string;
    taskCount: number;
    canDelete: boolean;
  };
};

export default function List() {
  const { space, list, colors, errors } = usePage<Props>().props;
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dismissed, setDismissed] = useState<string>();
  const problem = errors.list !== dismissed ? errors.list : undefined;

  return (
    <Page
      title={list.name}
      backLink={{
        label: "Listas",
        ...visit(`/espacos/${space.id}/parametros/listas`),
      }}
      secondaryActions={
        list.canDelete
          ? [
              {
                label: "Excluir lista",
                icon: "delete",
                variant: "danger",
                onClick: () => setDeleting(true),
              },
            ]
          : []
      }
    >
      <div className="stack">
        {problem && (
          <Banner
            tone="danger"
            title="A lista não foi excluída"
            onDismiss={() => setDismissed(problem)}
          >
            <p>{problem}</p>
          </Banner>
        )}
        <Card title="Lista">
          <DataList
            items={[
              {
                label: "Cor",
                value: <ListName name={list.colorName} color={list.color} />,
              },
              { label: "Tarefas", value: countText(list.taskCount) },
            ]}
          />
          <EditButton label="Editar lista" onClick={() => setEditing(true)} />
        </Card>
      </div>
      {editing && (
        <ListModal
          title="Editar lista"
          submitLabel="Salvar lista"
          url={`/listas/${list.id}/salvar`}
          initial={{ name: list.name, color: list.color }}
          colors={colors}
          onClose={() => setEditing(false)}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Excluir lista?"
        confirmAction={{
          label: "Excluir lista",
          icon: "delete",
          onClick: () => {
            setDeleting(false);
            router.post(`/listas/${list.id}/excluir`);
          },
        }}
      >
        <p>
          {list.taskCount === 0
            ? `“${list.name}” será excluída.`
            : `“${list.name}” e ${list.taskCount === 1 ? "a tarefa dela serão excluídas" : `as ${list.taskCount} tarefas dela serão excluídas`}.`}
        </p>
      </ConfirmDialog>
    </Page>
  );
}

List.layout = withAppLayout;
