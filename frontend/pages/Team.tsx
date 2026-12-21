import {
  Banner,
  Card,
  ConfirmDialog,
  History,
  Modal,
  Page,
  RadioField,
  Table,
  TextField,
  Toast,
  type ToastMessage,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useState } from "react";
import { SpaceModal, withAppLayout } from "../AppLayout";
import { FormModal, useErrors, useFormValues } from "../FormModal";
import { countText, visit } from "../labels";
import { post } from "../post";
import type { HistoryItem, Option, SharedProps, SpaceInfo } from "../types";

type Props = SharedProps & {
  space: SpaceInfo;
  isOwner: boolean;
  newInvitationLink: string | null;
  members: { id: number; name: string; role: string }[];
  roles?: Option[];
  listCount?: number;
  taskCount?: number;
  invitations?: { id: number; role: string; expires: string }[];
  events?: HistoryItem[];
};

type Dialog = "invite" | "rename" | "delete" | "leave" | undefined;

const listCountText = (count: number) =>
  count === 1 ? "1 lista" : `${count} listas`;

export default function Team() {
  const {
    space,
    isOwner,
    newInvitationLink,
    members,
    roles,
    listCount,
    taskCount,
    invitations,
    events,
    errors,
  } = usePage<Props>().props;
  const [dialog, setDialog] = useState<Dialog>();
  const [dismissed, setDismissed] = useState<string>();
  const [shownLink, setShownLink] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage>();
  const close = () => setDialog(undefined);
  const problem = errors.member !== dismissed ? errors.member : undefined;
  const base = `/espacos/${space.id}`;

  return (
    <Page
      title="Equipe"
      primaryAction={
        isOwner
          ? {
              label: "Convidar pessoa",
              icon: "add",
              onClick: () => setDialog("invite"),
            }
          : undefined
      }
      secondaryActions={[
        ...(isOwner
          ? [
              { label: "Renomear espaço", onClick: () => setDialog("rename") },
              {
                label: "Excluir espaço",
                icon: "delete" as const,
                variant: "danger" as const,
                onClick: () => setDialog("delete"),
              },
            ]
          : []),
        { label: "Sair do espaço", onClick: () => setDialog("leave") },
      ]}
    >
      <div className="stack">
        {problem && (
          <Banner
            tone="danger"
            title="Você não saiu do espaço"
            onDismiss={() => setDismissed(problem)}
          >
            <p>{problem}</p>
          </Banner>
        )}
        <Card title="Membros">
          <Table
            label="Membros"
            itemName={{ one: "pessoa", other: "pessoas" }}
            rows={members}
            rowId={({ id }) => String(id)}
            nameColumn={{
              id: "name",
              label: "Nome",
              value: ({ name }) => name,
              link: isOwner
                ? ({ id }) => visit(`${base}/equipe/${id}`)
                : undefined,
            }}
            columns={[
              { id: "role", label: "Papel", value: ({ role }) => role },
            ]}
            emptyState={{ title: "Nenhuma pessoa", headingLevel: 3 }}
          />
        </Card>
        {invitations && <Invitations base={base} invitations={invitations} />}
        {events && (
          <Card title="Registro do espaço">
            <History entries={events} />
          </Card>
        )}
      </div>
      {!dialog && newInvitationLink && newInvitationLink !== shownLink && (
        <InvitationLinkModal
          link={newInvitationLink}
          onClose={() => setShownLink(newInvitationLink)}
          onCopied={() => {
            setShownLink(newInvitationLink);
            setToast({ message: "Link copiado" });
          }}
        />
      )}
      <Toast toast={toast} onDismiss={() => setToast(undefined)} />
      {dialog === "invite" && roles && (
        <InviteModal base={base} roles={roles} onClose={close} />
      )}
      {dialog === "rename" && (
        <SpaceModal
          title="Renomear espaço"
          url={`${base}/salvar`}
          name={space.name}
          onClose={close}
        />
      )}
      <ConfirmDialog
        open={dialog === "delete"}
        onClose={close}
        title="Excluir espaço?"
        confirmAction={{
          label: "Excluir espaço",
          icon: "delete",
          onClick: () => {
            close();
            router.post(`${base}/excluir`);
          },
        }}
      >
        <p>
          “{space.name}” será excluído, com {listCountText(listCount ?? 0)} e{" "}
          {countText(taskCount ?? 0)}.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "leave"}
        onClose={close}
        title="Sair do espaço?"
        confirmAction={{
          label: "Sair do espaço",
          onClick: () => {
            close();
            router.post(`${base}/sair`);
          },
        }}
      >
        <p>Você deixa de ver as tarefas de “{space.name}”.</p>
      </ConfirmDialog>
    </Page>
  );
}

function Invitations({
  base,
  invitations,
}: {
  base: string;
  invitations: NonNullable<Props["invitations"]>;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  return (
    <Card title="Convites pendentes">
      <Table
        label="Convites pendentes"
        itemName={{ one: "convite", other: "convites" }}
        rows={invitations}
        rowId={({ id }) => String(id)}
        nameColumn={{ id: "role", label: "Papel", value: ({ role }) => role }}
        columns={[
          { id: "expires", label: "Vence em", value: ({ expires }) => expires },
        ]}
        selection={{
          selectedIds,
          onChange: setSelectedIds,
          actions: [
            {
              label: "Cancelar",
              onClick: () =>
                void post(`${base}/convites/cancelar`, {
                  ids: selectedIds,
                }).then(
                  () => setSelectedIds([]),
                  () => {},
                ),
            },
          ],
        }}
        emptyState={{ title: "Nenhum convite pendente", headingLevel: 3 }}
      />
    </Card>
  );
}

function InviteModal({
  base,
  roles,
  onClose,
}: {
  base: string;
  roles: Option[];
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({ role: "member" });
  return (
    <FormModal
      id="invite-form"
      title="Convidar pessoa"
      submitLabel="Gerar convite"
      url={`${base}/convites/criar`}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <RadioField
        id="invite-role"
        label="Papel"
        name="role"
        help="O link vale por 7 dias, para uma pessoa."
        options={roles}
        value={values.role}
        onChange={text("role")}
        error={errors.role}
      />
    </FormModal>
  );
}

function InvitationLinkModal({
  link,
  onClose,
  onCopied,
}: {
  link: string;
  onClose: () => void;
  onCopied: () => void;
}) {
  const [copyFailed, setCopyFailed] = useState(false);
  return (
    <Modal
      title="Link do convite"
      open
      onClose={onClose}
      primaryAction={{
        label: "Copiar link",
        onClick: () =>
          void Promise.resolve()
            .then(() => navigator.clipboard.writeText(link))
            .then(onCopied, () => setCopyFailed(true)),
      }}
    >
      {copyFailed && (
        <Banner tone="danger" title="Link não copiado">
          <p>Copie o link do campo.</p>
        </Banner>
      )}
      <TextField
        id="invitation-link"
        label="Link"
        help="O link não aparece de novo."
        value={link}
        readOnly
        onFocus={(event) => event.target.select()}
      />
    </Modal>
  );
}

Team.layout = withAppLayout;
