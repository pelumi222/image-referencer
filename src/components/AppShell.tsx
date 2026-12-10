"use client";

import { StoreProvider, useStore } from "./Store";
import DiscoverView from "./DiscoverView";
import LibraryView from "./LibraryView";
import PinterestView from "./PinterestView";
import ProjectCanvas from "./ProjectCanvas";

export default function AppShell() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}

function Shell() {
  const { ready, error, setError, busy, view, setView, projects, library, pinterest, createProject, removeProject, updateProject, photoById } =
    useStore();

  if (!ready) {
    return <div className="flex h-screen items-center justify-center text-neutral-500">{error ?? "Loading…"}</div>;
  }

  const project = view.kind === "project" ? projects.find((p) => p.id === view.id) : undefined;
  const navBtn = (active: boolean) =>
    `flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${active ? "bg-neutral-100 font-medium" : "hover:bg-neutral-50"}`;

  return (
    <div className="flex h-screen overflow-hidden bg-white text-neutral-900">
      <aside className="flex w-60 shrink-0 flex-col border-r border-neutral-200">
        <div className="px-4 pb-4 pt-5">
          <h1 className="text-sm font-medium">Image Referencer</h1>
          <p className="text-xs text-neutral-500">Find a mood. Keep it.</p>
        </div>
        <nav className="space-y-0.5 px-2">
          <button className={navBtn(view.kind === "discover")} onClick={() => setView({ kind: "discover" })}>
            Discover
          </button>
          <button className={navBtn(view.kind === "library")} onClick={() => setView({ kind: "library" })}>
            Library
            <span className="ml-auto text-xs text-neutral-400">{library.length}</span>
          </button>
          <button className={navBtn(view.kind === "pinterest")} onClick={() => setView({ kind: "pinterest" })}>
            Pinterest
            {pinterest?.connected && <span className="ml-auto text-xs text-neutral-400">connected</span>}
          </button>
        </nav>

        <div className="mt-5 flex items-center justify-between px-4 text-xs font-medium uppercase tracking-wide text-neutral-500">
          Projects
          <button
            onClick={async () => setView({ kind: "project", id: (await createProject()).id })}
            className="px-1.5 text-base leading-none text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
            aria-label="New project"
          >
            +
          </button>
        </div>
        <div className="mt-1 flex-1 overflow-y-auto px-2 pb-4">
          {projects.map((p) => (
            <div
              key={p.id}
              onClick={() => setView({ kind: "project", id: p.id })}
              className={`group mb-0.5 flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm ${
                view.kind === "project" && view.id === p.id ? "bg-neutral-100 font-medium" : "hover:bg-neutral-50"
              }`}
            >
              <div className="grid h-8 w-8 shrink-0 grid-cols-2 gap-px overflow-hidden bg-neutral-100">
                {p.items.slice(-4).map((i) => {
                  const ph = photoById.get(i.photoId);
                  // eslint-disable-next-line @next/next/no-img-element
                  return ph ? <img key={i.id} src={ph.src} alt="" className="h-full w-full object-cover" /> : null;
                })}
              </div>
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm(`Delete the project "${p.name}"? Its photos stay in your library.`)) removeProject(p.id);
                }}
                className="invisible text-neutral-400 hover:text-red-600 group-hover:visible"
                aria-label={`Delete ${p.name}`}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        {project && (
          <header className="flex items-center gap-3 border-b border-neutral-200 px-4 py-2.5">
            <input
              value={project.name}
              onChange={(e) => updateProject(project.id, (p) => ({ ...p, name: e.target.value }))}
              className="min-w-0 flex-1 px-1 text-lg font-medium outline-none focus:bg-neutral-100"
              aria-label="Project name"
            />
            <span className="text-sm text-neutral-400">{project.items.length} photos</span>
          </header>
        )}
        {(error || busy > 0) && (
          <div className={`px-4 py-2 text-sm ${error ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
            {error ?? "Saving photos…"}
            {error && (
              <button onClick={() => setError(null)} className="ml-2 underline">
                Dismiss
              </button>
            )}
          </div>
        )}
        {view.kind === "discover" && <DiscoverView />}
        {view.kind === "library" && <LibraryView />}
        {view.kind === "pinterest" && <PinterestView />}
        {project && <ProjectCanvas key={project.id} project={project} />}
      </main>
    </div>
  );
}
