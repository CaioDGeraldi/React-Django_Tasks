import {
  Banner,
  Card,
  ConfirmDialog,
  DataList,
  Page,
  RadioField,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { FormModal, useErrors, useFormValues } from "../FormModal";
import { EditButton, visit } from "../labels";
import type { Option, Role, SharedProps, SpaceInfo } from "../types";

type Props = SharedProps & {
  space: SpaceInfo;
  roles: Option[];
  member: {
    id: number;
    name: string;
    role: Role;
    roleName: string;
    isLastOwner: boolean;
  };
};

export default function Member() {
  const { space, roles, member, errors } = usePage<Props>().props;
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [dismissed, setDismissed] = useState<string>();
  const problem = errors.member !== dismissed ? errors.member : undefined;

  return (
    <Page
      title={member.name}
      backLink={{
        label: "Equipe",
        ...visit(`/espacos/${space.id}/equipe`),
      }}
      secondaryActions={
        member.isLastOwner
          ? []
          : [
              {
                label: "Remover pessoa",
                icon: "delete",
                variant: "danger",
                onClick: () => setRemoving(true),
              },
            ]
      }
    >
      <div className="stack">
        {problem && (
          <Banner
            tone="danger"
            title="A pessoa não foi removida"
            onDismiss={() => setDismissed(problem)}
          >
            <p>{problem}</p>
          </Banner>
        )}
        <Card title="Pessoa">
          <DataList items={[{ label: "Papel", value: member.roleName }]} />
          <EditButton label="Editar papel" onClick={() => setEditing(true)} />
        </Card>
      </div>
      {editing && (
        <RoleModal
          member={member}
          roles={roles}
          onClose={() => setEditing(false)}
        />
      )}
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title="Remover pessoa?"
        confirmAction={{
          label: "Remover pessoa",
          icon: "delete",
          onClick: () => {
            setRemoving(false);
            router.post(`/membros/${member.id}/remover`);
          },
        }}
      >
        <p>
          {member.name} perde o acesso ao espaço e deixa de ser responsável
          pelas tarefas.
        </p>
      </ConfirmDialog>
    </Page>
  );
}

function RoleModal({
  member,
  roles,
  onClose,
}: {
  member: Props["member"];
  roles: Option[];
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({ role: member.role });
  return (
    <FormModal
      id="role-form"
      title="Editar papel"
      submitLabel="Salvar papel"
      url={`/membros/${member.id}/papel`}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <RadioField
        id="member-role"
        label="Papel"
        name="role"
        help="Como Leitor, deixa de ser responsável pelas tarefas pendentes."
        options={roles}
        value={values.role}
        onChange={text("role")}
        error={errors.role}
      />
    </FormModal>
  );
}

Member.layout = withAppLayout;
