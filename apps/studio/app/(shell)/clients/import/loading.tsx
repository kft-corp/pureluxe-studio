import { ShellModulePage } from "@/components/shell";
import { pageCopy } from "@/config/page-copy";

export default function ClientsImportLoading() {
  return <ShellModulePage module="clients" {...pageCopy.clientsImport} />;
}
