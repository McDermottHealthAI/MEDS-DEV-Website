import { useEffect, useRef, useState } from "react";
import { parseLenientJson } from "../data/normalize";

export interface DroppedFile {
  name: string;
  data?: unknown;
  error?: string;
}

const KEY = "meds-dev:dropped";

/** Files dropped earlier in this browser (they persist across reloads until cleared in the debug panel). */
export function readDropped(): DroppedFile[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as DroppedFile[];
  } catch {
    return [];
  }
}

async function readFiles(files: FileList | File[]): Promise<DroppedFile[]> {
  return Promise.all(
    [...files].map(async (f) => {
      try {
        return { name: f.name, data: parseLenientJson(await f.text()).data };
      } catch (e) {
        return { name: f.name, error: `Could not parse: ${(e as Error).message}` };
      }
    }),
  );
}

/**
 * "Add local result" button, plus a page-wide drop target for `.json` files. Lets you preview an
 * Ask-MEDS result on the deployed site too, where the dev server's local-results/ folder is absent.
 */
export function DropZone({ onAdd }: { onAdd: (files: DroppedFile[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      onAdd(await readFiles(e.dataTransfer!.files));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [onAdd]);

  return (
    <>
      <button
        className="button button--outline button--secondary button--sm drop-button"
        onClick={() => input.current?.click()}
        title="Preview result JSON files (e.g. from Ask-MEDS) as local results; or drag them onto the page"
      >
        Add local result…
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        multiple
        hidden
        onChange={async (e) => {
          if (e.target.files?.length) onAdd(await readFiles(e.target.files));
          e.target.value = "";
        }}
      />
      {dragging && <div className="drop-overlay">Drop result JSON to preview it as a local result</div>}
    </>
  );
}
