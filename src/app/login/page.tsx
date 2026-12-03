import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser } from "@/lib/auth";

export default async function Login() {
  // Check the account exists, not just the login cookie: a cookie for a
  // deleted account would otherwise bounce between here and "/" forever.
  if (await currentUser()) redirect("/");
  return <AuthForm mode="login" />;
}
