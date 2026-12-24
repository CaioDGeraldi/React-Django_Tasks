import {
  Button,
  ErrorSummary,
  Form,
  PasswordField,
  SignInIllustration,
  StandalonePage,
  TextField,
} from "@caiodgeraldi/goose";
import { Link, usePage } from "@inertiajs/react";
import { useState } from "react";
import { post } from "../post";
import { brand } from "../AppLayout";
import type { SharedProps } from "../types";

export default function Login() {
  const { errors, next } = usePage<SharedProps & { next: string | null }>()
    .props;
  const [values, setValues] = useState({ username: "", password: "" });
  const [sending, setSending] = useState(false);
  const general = errors.__all__;

  return (
    <StandalonePage
      title="Entrar"
      illustration={SignInIllustration}
      brand={
        <span className="brand">
          {brand.mark}
          {brand.name}
        </span>
      }
    >
      <Form
        id="login-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setSending(true);
          post("/entrar", { ...values, next }).catch(() => setSending(false));
        }}
      >
        <ErrorSummary
          errors={
            general ? [{ message: general, fieldId: "login-username" }] : []
          }
        />
        <TextField
          id="login-username"
          label="Usuário"
          autoComplete="username"
          value={values.username}
          onChange={(event) =>
            setValues({ ...values, username: event.target.value })
          }
          error={errors.username}
        />
        <PasswordField
          id="login-password"
          label="Senha"
          autoComplete="current-password"
          value={values.password}
          onChange={(event) =>
            setValues({ ...values, password: event.target.value })
          }
          error={errors.password}
        />
        <Button
          label="Entrar"
          type="submit"
          variant="primary"
          busy={sending}
          busyLabel="Entrando"
        />
      </Form>
      <p>
        Primeira vez?{" "}
        <Link
          href={
            next
              ? `/criar-conta?next=${encodeURIComponent(next)}`
              : "/criar-conta"
          }
        >
          Criar conta
        </Link>
      </p>
    </StandalonePage>
  );
}
