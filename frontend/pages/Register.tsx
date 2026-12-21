import {
  Button,
  ErrorSummary,
  Form,
  PasswordField,
  StandalonePage,
  TextField,
} from "@caiodgeraldi/goose";
import { Link, usePage } from "@inertiajs/react";
import { useState } from "react";
import { post } from "../post";
import { brand } from "../AppLayout";
import type { SharedProps } from "../types";

const fieldIds: Record<string, string> = {
  username: "register-username",
  password1: "register-password1",
  password2: "register-password2",
};

export default function Register() {
  const { errors } = usePage<SharedProps>().props;
  const [values, setValues] = useState({
    username: "",
    password1: "",
    password2: "",
  });
  const [sending, setSending] = useState(false);
  const set =
    (field: keyof typeof values) => (event: { target: { value: string } }) =>
      setValues({ ...values, [field]: event.target.value });

  return (
    <StandalonePage
      title="Criar conta"
      brand={
        <span className="brand">
          {brand.mark}
          {brand.name}
        </span>
      }
    >
      <Form
        id="register-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setSending(true);
          post("/criar-conta", values).catch(() => setSending(false));
        }}
      >
        <ErrorSummary
          errors={Object.entries(errors).map(([field, message]) => ({
            message,
            fieldId: fieldIds[field],
          }))}
        />
        <TextField
          id={fieldIds.username}
          label="Usuário"
          autoComplete="username"
          value={values.username}
          onChange={set("username")}
          error={errors.username}
        />
        <PasswordField
          id={fieldIds.password1}
          label="Senha"
          autoComplete="new-password"
          value={values.password1}
          onChange={set("password1")}
          error={errors.password1}
        />
        <PasswordField
          id={fieldIds.password2}
          label="Repita a senha"
          autoComplete="new-password"
          value={values.password2}
          onChange={set("password2")}
          error={errors.password2}
        />
        <Button
          label="Criar conta"
          type="submit"
          variant="primary"
          busy={sending}
          busyLabel="Criando conta"
        />
      </Form>
      <p>
        Já tem conta? <Link href="/entrar">Entrar</Link>
      </p>
    </StandalonePage>
  );
}
