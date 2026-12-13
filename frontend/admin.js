layui.use(["table", "form", "layer", "util"], () => {
  const table = layui.table;
  const form = layui.form;
  const layer = layui.layer;
  const util = layui.util;

  let search = "";
  let loading = false;

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatDate(value) {
    if (!value) return "Never";
    return util.toDateString(value, "yyyy-MM-dd HH:mm");
  }

  function render(data) {
    document.querySelector("#clipCount").textContent =
      data.stats?.clip_count ?? 0;
    document.querySelector("#snapshotCount").textContent =
      data.stats?.snapshot_count ?? 0;
    document.querySelector("#storedBytes").textContent = formatBytes(
      data.stats?.stored_bytes,
    );

    table.render({
      elem: "#clipTable",
      id: "clipTable",
      data: data.clips,
      page: true,
      limit: 10,
      limits: [10, 20, 50],
      text: {
        none: search ? "No clipboards match your search." : "No clipboards yet.",
      },
      cols: [
        [
          {
            field: "name",
            title: "Clipboard",
            width: 140,
            templet(data) {
              return `<a class="admin-clip-name" href="/${encodeURIComponent(
                data.name,
              )}" target="_blank">/${util.escape(data.name)}</a>`;
            },
          },
          {
            field: "preview",
            title: "Preview",
            minWidth: 300,
            templet(data) {
              const preview = data.preview?.trim() || "Empty clipboard";
              return `<span class="admin-preview">${util.escape(preview)}</span>`;
            },
          },
          {
            field: "updated_at",
            title: "Updated",
            width: 160,
            templet: (data) => formatDate(data.updated_at),
          },
          {
            field: "expires_at",
            title: "Expires",
            width: 160,
            templet: (data) => formatDate(data.expires_at),
          },
          {
            field: "content_hash",
            title: "Snapshot",
            width: 150,
            templet(data) {
              return `<a class="admin-hash" href="/${util.escape(
                data.content_hash,
              )}" target="_blank">#${util.escape(
                data.content_hash.slice(0, 8),
              )}</a>`;
            },
          },
          {
            title: "Actions",
            width: 220,
            toolbar: "#clipActions",
          },
        ],
      ],
    });
  }

  async function loadClips() {
    if (loading) return;
    loading = true;

    try {
      const response = await fetch(
        `/api/admin/clips?search=${encodeURIComponent(search)}`,
        { headers: { Accept: "application/json" } },
      );
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "Unable to load clipboards");
      }

      render(data);
    } catch (error) {
      layer.msg(error.message, { icon: 2 });
    } finally {
      loading = false;
    }
  }

  async function deleteClip(name) {
    try {
      const response = await fetch(
        `/api/admin/clips/${encodeURIComponent(name)}`,
        { method: "DELETE" },
      );

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error ?? "Unable to delete clipboard");
      }

      layer.msg("Clipboard deleted", { icon: 1 });
      await loadClips();
    } catch (error) {
      layer.msg(error.message, { icon: 2 });
    }
  }

  form.on("submit(search)", (data) => {
    search = data.field.search.trim();
    loadClips();
    return false;
  });

  table.on("tool(clipTable)", (data) => {
    const clip = data.data;

    if (data.event === "open") {
      window.open(`/${encodeURIComponent(clip.name)}`, "_blank");
    }

    if (data.event === "snapshot") {
      window.open(`/${clip.content_hash}`, "_blank");
    }

    if (data.event === "delete") {
      layer.confirm(
        `Delete /${util.escape(clip.name)}? Its read-only snapshots will remain.`,
        { title: "Delete clipboard", icon: 3 },
        (index) => {
          layer.close(index);
          deleteClip(clip.name);
        },
      );
    }
  });

  document.querySelector("#refreshButton").addEventListener("click", loadClips);
  loadClips();
});
