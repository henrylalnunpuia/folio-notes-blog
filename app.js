(function () {
  "use strict";

  const STORAGE_KEY = "folio.entries.v1";
  const THEME_KEY = "folio.theme";

  function makeId() {
    return typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `id-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function defaultEntries() {
    const now = Date.now();
    return [
      {
        id: "sample-note",
        type: "note",
        status: "draft",
        title: "Quick Note",
        body: "Use this tab for everyday notes, ideas, and to-do lists.\n\nIf a note turns into something you want to share, click Move to Blog at the bottom.",
        createdAt: now - 3600 * 1000,
        updatedAt: now - 3600 * 1000,
      },
      {
        id: "sample-post",
        type: "post",
        status: "published",
        title: "Welcome to My Blog",
        body: "This is a simple space for writing and reading posts.\n\nNo complex menus or settings—just write a title, type your thoughts, and hit Done. Everything saves automatically in your browser.",
        createdAt: now - 7200 * 1000,
        updatedAt: now - 7200 * 1000,
      },
    ];
  }

  // ── Safe Text Formatting ──

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatInline(raw) {
    let out = escapeHtml(raw);
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    return out;
  }

  function formatBodyHtml(text) {
    const blocks = String(text || "").replace(/\r\n?/g, "\n").split(/\n\s*\n/);
    const html = [];

    for (const block of blocks) {
      const trimmed = block.trim();
      if (!trimmed) continue;

      const lines = trimmed.split("\n");
      if (lines.length === 1 && /^###\s+/.test(trimmed)) {
        html.push(`<h3>${formatInline(trimmed.replace(/^###\s+/, ""))}</h3>`);
      } else if (lines.length === 1 && /^#{1,2}\s+/.test(trimmed)) {
        html.push(`<h2>${formatInline(trimmed.replace(/^#{1,2}\s+/, ""))}</h2>`);
      } else if (lines.every((l) => /^>\s?/.test(l))) {
        const quote = lines.map((l) => formatInline(l.replace(/^>\s?/, ""))).join("<br />");
        html.push(`<blockquote>${quote}</blockquote>`);
      } else if (lines.every((l) => /^[-*]\s+/.test(l))) {
        const items = lines.map((l) => `<li>${formatInline(l.replace(/^[-*]\s+/, ""))}</li>`).join("");
        html.push(`<ul>${items}</ul>`);
      } else {
        html.push(`<p>${lines.map(formatInline).join("<br />")}</p>`);
      }
    }

    return html.join("") || "<p><em>No content yet.</em></p>";
  }

  function getExcerpt(text, max = 140) {
    const plain = String(text || "")
      .replace(/^#+\s+/gm, "")
      .replace(/^>\s?/gm, "")
      .replace(/^[-*]\s+/gm, "")
      .replace(/\*\*/g, "")
      .replace(/\s+/g, " ")
      .trim();
    return plain.length > max ? plain.slice(0, max).trimEnd() + "…" : plain;
  }

  function formatDate(ts) {
    return new Date(ts || Date.now()).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  // ── State ──

  let entries = [];
  let activeTab = "notes"; // "notes" | "blog"
  let activeNoteId = null;
  let activePostId = null;
  let blogScreen = "list"; // "list" | "read" | "edit"
  let saveTimer = null;

  // ── Elements ──

  const $ = (id) => document.getElementById(id);
  const el = {
    brandBtn: $("brandBtn"),
    tabNotes: $("tabNotes"),
    tabBlog: $("tabBlog"),
    themeBtn: $("themeBtn"),
    themeIcon: $("themeIcon"),

    notesView: $("notesView"),
    noteSearch: $("noteSearch"),
    newNoteBtn: $("newNoteBtn"),
    noteList: $("noteList"),
    noteEmpty: $("noteEmpty"),
    emptyNewNoteBtn: $("emptyNewNoteBtn"),
    noteEditor: $("noteEditor"),
    noteTitle: $("noteTitle"),
    noteBody: $("noteBody"),
    noteStatus: $("noteStatus"),
    noteToBlogBtn: $("noteToBlogBtn"),
    deleteNoteBtn: $("deleteNoteBtn"),

    blogView: $("blogView"),
    blogListView: $("blogListView"),
    newPostBtn: $("newPostBtn"),
    postList: $("postList"),
    blogEmpty: $("blogEmpty"),
    emptyNewPostBtn: $("emptyNewPostBtn"),

    blogReadView: $("blogReadView"),
    backToBlogBtn: $("backToBlogBtn"),
    editPostBtn: $("editPostBtn"),
    deletePostBtn: $("deletePostBtn"),
    postArticle: $("postArticle"),

    blogEditView: $("blogEditView"),
    cancelPostEditBtn: $("cancelPostEditBtn"),
    postStatusToggle: $("postStatusToggle"),
    donePostEditBtn: $("donePostEditBtn"),
    postTitle: $("postTitle"),
    postBody: $("postBody"),
    postSaveStatus: $("postSaveStatus"),
    deletePostEditBtn: $("deletePostEditBtn"),
  };

  // ── Storage ──

  function loadData() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (Array.isArray(saved) && saved.length > 0) {
        entries = saved;
        return;
      }
    } catch {
      // ignore invalid storage
    }
    entries = defaultEntries();
    saveNow();
  }

  function saveNow() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // ignore quota errors
    }
  }

  function scheduleSave(statusEl) {
    statusEl.textContent = "Saving...";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveNow();
      statusEl.textContent = "Saved";
    }, 220);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    el.themeIcon.textContent = theme === "dark" ? "☀" : "☾";
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }

  function loadTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch {
      // ignore
    }
    if (saved === "dark" || saved === "light") {
      applyTheme(saved);
    } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
      applyTheme("dark");
    } else {
      applyTheme("light");
    }
  }

  // ── Helpers ──

  function getNotes() {
    const q = el.noteSearch.value.trim().toLowerCase();
    return entries
      .filter((e) => e.type === "note")
      .filter((e) => !q || `${e.title} ${e.body}`.toLowerCase().includes(q))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function getPosts() {
    return entries
      .filter((e) => e.type === "post")
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function findEntry(id) {
    return entries.find((e) => e.id === id) || null;
  }

  // ── Render ──

  function renderTabs() {
    const isNotes = activeTab === "notes";
    el.notesView.hidden = !isNotes;
    el.blogView.hidden = isNotes;
    el.tabNotes.classList.toggle("is-active", isNotes);
    el.tabNotes.setAttribute("aria-pressed", String(isNotes));
    el.tabBlog.classList.toggle("is-active", !isNotes);
    el.tabBlog.setAttribute("aria-pressed", String(!isNotes));
  }

  function renderNotes() {
    const notes = getNotes();

    if (activeNoteId && !findEntry(activeNoteId)) {
      activeNoteId = null;
    }
    if (!activeNoteId && notes.length > 0 && !el.noteSearch.value.trim()) {
      activeNoteId = notes[0].id;
    }

    if (notes.length === 0) {
      el.noteList.innerHTML = `<li class="list-empty">${el.noteSearch.value ? "No matching notes." : "No notes yet."}</li>`;
    } else {
      el.noteList.innerHTML = notes
        .map(
          (note) => `
          <li>
            <button type="button" class="note-item${note.id === activeNoteId ? " is-selected" : ""}" data-note-id="${escapeHtml(note.id)}">
              <span class="note-item-title">${escapeHtml(note.title || "Untitled Note")}</span>
              <span class="note-item-preview">${escapeHtml(getExcerpt(note.body, 60) || "Empty note")}</span>
              <span class="note-item-date">${escapeHtml(formatDate(note.updatedAt))}</span>
            </button>
          </li>`
        )
        .join("");
    }

    const active = findEntry(activeNoteId);
    if (!active || active.type !== "note") {
      el.noteEmpty.hidden = false;
      el.noteEditor.hidden = true;
      return;
    }

    el.noteEmpty.hidden = true;
    el.noteEditor.hidden = false;
    if (document.activeElement !== el.noteTitle) el.noteTitle.value = active.title || "";
    if (document.activeElement !== el.noteBody) el.noteBody.value = active.body || "";
    el.noteStatus.textContent = "Saved";
  }

  function renderBlog() {
    el.blogListView.hidden = blogScreen !== "list";
    el.blogReadView.hidden = blogScreen !== "read";
    el.blogEditView.hidden = blogScreen !== "edit";

    if (blogScreen === "list") {
      const posts = getPosts();
      el.blogEmpty.hidden = posts.length > 0;
      el.postList.innerHTML = posts
        .map((post) => {
          const badge = post.status === "draft" ? `<span class="draft-badge">Draft</span>` : "";
          return `
            <button type="button" class="post-card" data-post-id="${escapeHtml(post.id)}">
              <div class="post-card-meta">
                <span>${escapeHtml(formatDate(post.updatedAt))}</span>
                ${badge}
              </div>
              <h2>${escapeHtml(post.title || "Untitled Post")}</h2>
              <p>${escapeHtml(getExcerpt(post.body, 170) || "No content yet.")}</p>
            </button>`;
        })
        .join("");
      return;
    }

    const post = findEntry(activePostId);
    if (!post) {
      blogScreen = "list";
      renderBlog();
      return;
    }

    if (blogScreen === "read") {
      const badge = post.status === "draft" ? `<span class="draft-badge">Draft</span>` : "";
      el.postArticle.innerHTML = `
        <h1>${escapeHtml(post.title || "Untitled Post")}</h1>
        <div class="post-article-meta">
          <span>${escapeHtml(formatDate(post.updatedAt))}</span>
          ${badge}
        </div>
        <div class="post-article-body">${formatBodyHtml(post.body)}</div>
      `;
      return;
    }

    // edit screen
    el.postTitle.value = post.title || "";
    el.postBody.value = post.body || "";
    el.postStatusToggle.textContent = post.status === "published" ? "Published" : "Draft";
    el.postSaveStatus.textContent = "Saved";
  }

  function switchTab(tab) {
    activeTab = tab;
    if (tab === "blog") blogScreen = "list";
    renderTabs();
    if (tab === "notes") renderNotes();
    else renderBlog();
  }

  // ── Actions ──

  function createNote() {
    const now = Date.now();
    const note = {
      id: makeId(),
      type: "note",
      status: "draft",
      title: "",
      body: "",
      createdAt: now,
      updatedAt: now,
    };
    entries.unshift(note);
    activeNoteId = note.id;
    el.noteSearch.value = "";
    saveNow();
    renderNotes();
    el.noteTitle.focus();
  }

  function createPost() {
    const now = Date.now();
    const post = {
      id: makeId(),
      type: "post",
      status: "published",
      title: "",
      body: "",
      createdAt: now,
      updatedAt: now,
    };
    entries.unshift(post);
    activePostId = post.id;
    blogScreen = "edit";
    saveNow();
    renderBlog();
    el.postTitle.focus();
  }

  function deleteNote() {
    const note = findEntry(activeNoteId);
    if (!note) return;
    if (!window.confirm(`Delete "${note.title || "Untitled Note"}"?`)) return;
    entries = entries.filter((e) => e.id !== note.id);
    activeNoteId = getNotes()[0]?.id || null;
    saveNow();
    renderNotes();
  }

  function deletePost() {
    const post = findEntry(activePostId);
    if (!post) return;
    if (!window.confirm(`Delete "${post.title || "Untitled Post"}"?`)) return;
    entries = entries.filter((e) => e.id !== post.id);
    activePostId = null;
    blogScreen = "list";
    saveNow();
    renderBlog();
  }

  // ── Events ──

  el.brandBtn.addEventListener("click", (e) => {
    e.preventDefault();
    switchTab("notes");
  });
  el.tabNotes.addEventListener("click", () => switchTab("notes"));
  el.tabBlog.addEventListener("click", () => switchTab("blog"));

  el.themeBtn.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  });

  // Notes events
  el.newNoteBtn.addEventListener("click", createNote);
  el.emptyNewNoteBtn.addEventListener("click", createNote);
  el.noteSearch.addEventListener("input", renderNotes);

  el.noteList.addEventListener("click", (e) => {
    const item = e.target.closest("[data-note-id]");
    if (!item) return;
    activeNoteId = item.dataset.noteId;
    renderNotes();
  });

  el.noteTitle.addEventListener("input", (e) => {
    const note = findEntry(activeNoteId);
    if (!note) return;
    note.title = e.target.value;
    note.updatedAt = Date.now();
    renderNotes();
    scheduleSave(el.noteStatus);
  });

  el.noteBody.addEventListener("input", (e) => {
    const note = findEntry(activeNoteId);
    if (!note) return;
    note.body = e.target.value;
    note.updatedAt = Date.now();
    renderNotes();
    scheduleSave(el.noteStatus);
  });

  el.noteToBlogBtn.addEventListener("click", () => {
    const note = findEntry(activeNoteId);
    if (!note) return;
    note.type = "post";
    note.status = "published";
    note.updatedAt = Date.now();
    activePostId = note.id;
    activeNoteId = null;
    saveNow();
    activeTab = "blog";
    blogScreen = "read";
    renderTabs();
    renderBlog();
  });

  el.deleteNoteBtn.addEventListener("click", deleteNote);

  // Blog events
  el.newPostBtn.addEventListener("click", createPost);
  el.emptyNewPostBtn.addEventListener("click", createPost);

  el.postList.addEventListener("click", (e) => {
    const card = e.target.closest("[data-post-id]");
    if (!card) return;
    activePostId = card.dataset.postId;
    blogScreen = "read";
    renderBlog();
    window.scrollTo({ top: 0, behavior: "instant" });
  });

  el.backToBlogBtn.addEventListener("click", () => {
    blogScreen = "list";
    renderBlog();
  });
  el.cancelPostEditBtn.addEventListener("click", () => {
    blogScreen = "list";
    renderBlog();
  });
  el.editPostBtn.addEventListener("click", () => {
    blogScreen = "edit";
    renderBlog();
    el.postTitle.focus();
  });
  el.donePostEditBtn.addEventListener("click", () => {
    saveNow();
    blogScreen = "read";
    renderBlog();
  });

  el.postStatusToggle.addEventListener("click", () => {
    const post = findEntry(activePostId);
    if (!post) return;
    post.status = post.status === "published" ? "draft" : "published";
    post.updatedAt = Date.now();
    el.postStatusToggle.textContent = post.status === "published" ? "Published" : "Draft";
    saveNow();
  });

  el.postTitle.addEventListener("input", (e) => {
    const post = findEntry(activePostId);
    if (!post) return;
    post.title = e.target.value;
    post.updatedAt = Date.now();
    scheduleSave(el.postSaveStatus);
  });

  el.postBody.addEventListener("input", (e) => {
    const post = findEntry(activePostId);
    if (!post) return;
    post.body = e.target.value;
    post.updatedAt = Date.now();
    scheduleSave(el.postSaveStatus);
  });

  el.deletePostBtn.addEventListener("click", deletePost);
  el.deletePostEditBtn.addEventListener("click", deletePost);

  // ── Start ──

  loadTheme();
  loadData();
  activeNoteId = getNotes()[0]?.id || null;
  renderTabs();
  renderNotes();
})();
