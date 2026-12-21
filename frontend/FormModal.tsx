import { Form, Modal } from "@caiodgeraldi/goose";
import { usePage } from "@inertiajs/react";
import { useState, type ReactNode } from "react";
import { post } from "./post";
import type { SharedProps } from "./types";

export function useFormValues<Values extends Record<string, string | boolean>>(
  initial: Values,
) {
  const [values, setValues] = useState(initial);
  const changed = Object.keys(initial).some(
    (field) => values[field] !== initial[field],
  );
  const text =
    (field: keyof Values) => (event: { target: { value: string } }) =>
      setValues({ ...values, [field]: event.target.value });
  const set = (field: keyof Values) => (value: string | boolean) =>
    setValues({ ...values, [field]: value });
  return { values, changed, text, set };
}

export function useErrors() {
  return usePage<SharedProps>().props.errors;
}

export function FormModal({
  id,
  title,
  submitLabel,
  url,
  data,
  changed,
  onClose,
  onSaved,
  children,
}: {
  id: string;
  title: string;
  submitLabel: string;
  url: string;
  data: Record<string, unknown>;
  changed: boolean;
  onClose: () => void;
  onSaved?: () => void;
  children: ReactNode;
}) {
  const [sending, setSending] = useState(false);
  return (
    <Modal
      title={title}
      open
      onClose={onClose}
      unsavedChanges={changed}
      primaryAction={{
        label: submitLabel,
        type: "submit",
        form: id,
        busy: sending,
      }}
    >
      <Form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setSending(true);
          post(url, data).then(
            () => {
              onSaved?.();
              onClose();
            },
            () => setSending(false),
          );
        }}
      >
        {children}
      </Form>
    </Modal>
  );
}
