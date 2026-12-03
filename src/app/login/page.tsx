import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUserId } from "@/lib/auth";

export default async function Login() {
  if (await currentUserId()) redirect("/");
  return <AuthForm mode="login" />;
}
