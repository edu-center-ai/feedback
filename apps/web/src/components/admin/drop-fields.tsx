import { Button } from "@openheard/ui/components/button";
import { Checkbox } from "@openheard/ui/components/checkbox";
import { Input } from "@openheard/ui/components/input";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { IMAGE_TYPES, checkImage } from "@/lib/attachments";
import { AUDIENCES, AUDIENCE_LABELS, type Drop } from "@/lib/feature-drops";

// A date input works in the editor's own day; the announcement runs to its end.
function toDay(d: unknown) {
  if (!d) return "";
  const at = new Date(d as string | Date);
  return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}
const endOf = (day: string) => (day ? new Date(`${day}T23:59:59`) : null);

// The "Show in the FlowCenter app" part of the changelog editor.
export function DropFields({ value, onChange }: { value: Drop; onChange: (d: Drop) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  // Kept as typed: half a year is a valid date that must not rewrite the field.
  const [day, setDay] = useState(() => toDay(value.expiresAt));
  const audiences = value.audiences ?? [];
  const set = (patch: Partial<Drop>) => onChange({ ...value, ...patch });

  async function upload(file: File) {
    const problem = checkImage(file);
    if (problem) return toast.error(problem);
    setUploading(true);
    try {
      const res = await fetch("/api/uploads", { method: "POST", body: file });
      const data = (await res.json()) as { attachment?: { url: string }; error?: string };
      if (!data.attachment) throw new Error(data.error);
      set({ imageUrl: data.attachment.url });
    } catch (err) {
      toast.error((err instanceof Error && err.message) || "Could not upload the image");
    } finally {
      setUploading(false);
    }
  }

  return (
    <fieldset className="flex flex-col gap-3 border-t pt-6">
      <legend className="sr-only">Show in the FlowCenter app</legend>
      <div aria-hidden className="text-xs font-medium text-muted-foreground">Show in the FlowCenter app</div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {AUDIENCES.map((a) => (
          <label key={a} className="inline-flex min-h-7 cursor-pointer items-center gap-2 text-[13px]">
            <Checkbox checked={audiences.includes(a)} onCheckedChange={(on) => set({ audiences: AUDIENCES.filter((x) => (x === a ? on === true : audiences.includes(x))) })} />
            {AUDIENCE_LABELS[a]}
          </label>
        ))}
      </div>
      {audiences.length ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {value.imageUrl ? <img src={value.imageUrl} alt="Announcement" className="h-24 rounded-md border object-cover" /> : null}
            <input
              ref={fileRef}
              type="file"
              accept={IMAGE_TYPES.join(",")}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void upload(file);
              }}
            />
            <Button size="sm" variant="secondary" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? "Uploading" : value.imageUrl ? "Replace image" : "Add image"}
            </Button>
            {value.imageUrl ? (
              <Button size="sm" variant="ghost" onClick={() => set({ imageUrl: null })}>
                Remove
              </Button>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
            <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
              Button text
              <Input value={value.actionLabel ?? ""} maxLength={40} placeholder="Dùng thử" onChange={(e) => set({ actionLabel: e.target.value || null })} />
            </label>
            <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
              Button link
              <Input value={value.actionUrl ?? ""} maxLength={500} placeholder="/teacher/dashboard or https://" onChange={(e) => set({ actionUrl: e.target.value || null })} />
            </label>
            <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
              Show until
              <Input
                type="date"
                className="dark:scheme-dark"
                value={day}
                onChange={(e) => {
                  setDay(e.target.value);
                  set({ expiresAt: endOf(e.target.value) });
                }}
              />
            </label>
          </div>
          <p className="text-[12px] text-faint">Once published, the app can show this entry to the people ticked. It stays on the public changelog too, so do not include center or student data.</p>
        </>
      ) : (
        <p className="text-[12px] text-faint">Nobody ticked: this entry stays on the hub only.</p>
      )}
    </fieldset>
  );
}
