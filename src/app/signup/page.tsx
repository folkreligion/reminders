import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUserId } from "@/lib/auth";

export default async function Signup() {
  if (await currentUserId()) redirect("/");
  if (process.env.ALLOW_SIGNUPS === "false") redirect("/login");
  return <AuthForm mode="signup" />;
}
