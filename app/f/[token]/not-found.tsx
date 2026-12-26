import { NotFoundText } from "@/components/NotFoundText";

/** The office made a new link, or the message was cut short. The farmer needs to know whom to ask. */
export default function LinkNotFound() {
  return <NotFoundText what="link" phone={process.env.OFFICE_PHONE} />;
}
