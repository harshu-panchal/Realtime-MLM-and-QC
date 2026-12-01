import { toast } from "sonner";

// Opens the device share sheet, falling back to copying the link.
export const shareApp = async (appName = "our app") => {
  const url = window.location.origin;
  const text = `Join me on ${appName}`;
  try {
    if (navigator.share) {
      await navigator.share({ title: appName, text, url });
      return;
    }
    await navigator.clipboard.writeText(`${text}: ${url}`);
    toast.success("Invite link copied");
  } catch (error) {
    // AbortError means the user closed the share sheet.
    if (error?.name !== "AbortError") toast.error("Could not share the invite link");
  }
};
