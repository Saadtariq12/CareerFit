import { useState } from "react";
import Button from "../common/Button";
import Input from "../common/Input";
import { InlineError } from "../common/States";
import { useAuth } from "../../contexts/AuthContext";
import { getErrorMessage } from "../../api/axiosInstance";

export default function LoginForm({ onSuccess }) {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const user = await login({ identifier: identifier.trim(), password });
      onSuccess?.(user);
    } catch (err) {
      // The backend distinguishes "user does not exist" from "invalid password";
      // showing its message verbatim keeps that distinction.
      setError(getErrorMessage(err, "Could not log you in."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Input
        label="Email or username"
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
        autoComplete="username"
        required
      />
      <Input
        label="Password"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        required
      />

      <InlineError message={error} />

      <Button type="submit" loading={submitting} className="mt-1 w-full">
        Log in
      </Button>
    </form>
  );
}
