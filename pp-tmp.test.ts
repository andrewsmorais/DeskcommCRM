import { isPublicPath } from "@/lib/auth/public-paths";
for (const p of ["/api/v1/contacts","/api/v1/ai/agents","/api/v1/team/members","/api/v1/conversations"]) console.log(p, isPublicPath(p));
