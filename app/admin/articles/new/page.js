import { Head, Flash } from "../../../ui";
import Editor from "../Editor";

export default function NewArticle({ searchParams }) {
  return <><Head title="New article" /><Flash searchParams={searchParams} /><Editor /></>;
}
