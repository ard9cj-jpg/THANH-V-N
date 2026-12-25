import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Folder,
  FolderPlus,
  Loader2,
  Music,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Upload,
  Wind,
  X,
} from "lucide-react";
import {
  BuiltinSfxId,
  CustomSfxFolderId,
  SfxCategoryId,
  SfxFolderId,
  SfxMode,
} from "../types";
import {
  BREATH_LIBRARY_CHANGED_EVENT,
  BREATH_PRESET_OPTIONS,
  BuiltinBreakCueId,
  BuiltinBreakOverrideMeta,
  listBuiltinBreakOverrides,
  playLiveBreathCueAsync,
  replaceBuiltinBreakCueFile,
  restoreAllBuiltinBreakCues,
  restoreBuiltinBreakCue,
  stopLiveBreathCue,
  unlockBreathAudioContext,
} from "../utils/breathSound";
import {
  BuiltinOutroId,
  BuiltinOutroOverrideMeta,
  OUTRO_LIBRARY_CHANGED_EVENT,
  OUTRO_MUSIC_OPTIONS,
  listBuiltinOutroOverrides,
  playLiveOutroPreview,
  replaceBuiltinOutroFile,
  restoreAllBuiltinOutros,
  restoreBuiltinOutro,
  stopLiveOutro,
  unlockOutroAudioContext,
} from "../utils/outroMusic";
import {
  BuiltinSfxOverrideMeta,
  CustomSfxEntry,
  CustomSfxFolder,
  SFX_CATALOG,
  SFX_CATEGORIES,
  SFX_LIBRARY_CHANGED_EVENT,
  createCustomSfxFolder,
  deleteCustomSfxEntry,
  deleteCustomSfxFolder,
  getSfxFolderLabel,
  importCustomSfxFile,
  listBuiltinSfxOverrides,
  listCustomSfxEntries,
  listCustomSfxFolders,
  playLiveSfxPreview,
  renameCustomSfxFolder,
  replaceBuiltinSfxFile,
  replaceCustomSfxFile,
  restoreAllBuiltinSfxOverrides,
  restoreBuiltinSfx,
  stopLiveSfxPreview,
  unlockSfxAudioContext,
  updateCustomSfxEntry,
} from "../utils/sfxEngine";

type FilterTab =
  | "all"
  | "narrator_breaks"
  | "chapter_outros"
  | SfxFolderId
  | "custom"
  | "overridden";

interface SoundLibraryTabProps {
  showAddForm: boolean;
  onOpenAddForm: () => void;
  onCloseAddForm: () => void;
}

function normalizeVi(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

const BUILTIN_CATEGORY_IDS = new Set<string>(SFX_CATEGORIES.map((c) => c.id));

const CATEGORY_LABEL_MAP: Record<SfxCategoryId, string> = SFX_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item.shortLabel;
    return acc;
  },
  {} as Record<SfxCategoryId, string>
);

export function SoundLibraryTab({
  showAddForm,
  onOpenAddForm,
  onCloseAddForm,
}: SoundLibraryTabProps) {
  const [customList, setCustomList] = useState<CustomSfxEntry[]>(() =>
    listCustomSfxEntries()
  );
  const [customFolders, setCustomFolders] = useState<CustomSfxFolder[]>(() =>
    listCustomSfxFolders()
  );
  const [overrides, setOverrides] = useState<Record<string, BuiltinSfxOverrideMeta>>(
    () => listBuiltinSfxOverrides()
  );
  const [breakOverrides, setBreakOverrides] = useState<
    Record<string, BuiltinBreakOverrideMeta>
  >(() => listBuiltinBreakOverrides());
  const [outroOverrides, setOutroOverrides] = useState<
    Record<string, BuiltinOutroOverrideMeta>
  >(() => listBuiltinOutroOverrides());
  const [activeFilter, setActiveFilter] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Add new custom SFX form states
  const [newName, setNewName] = useState<string>("");
  const [newMode, setNewMode] = useState<SfxMode>("oneshot");
  const [newFolderId, setNewFolderId] = useState<SfxFolderId | "">("");
  const [selectedNewFile, setSelectedNewFile] = useState<File | null>(null);
  const [isAddingNew, setIsAddingNew] = useState<boolean>(false);

  // Inline create-folder states (inside add-sound form AND standalone in filter bar)
  const [showInlineFormFolder, setShowInlineFormFolder] = useState<boolean>(false);
  const [inlineFormFolderName, setInlineFormFolderName] = useState<string>("");
  const [showCreateFolderBar, setShowCreateFolderBar] = useState<boolean>(false);
  const [newStandaloneFolderName, setNewStandaloneFolderName] = useState<string>("");

  // Active custom folder rename / delete confirmation states
  const [renamingFolderId, setRenamingFolderId] = useState<CustomSfxFolderId | null>(
    null
  );
  const [renamingFolderValue, setRenamingFolderValue] = useState<string>("");
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] =
    useState<CustomSfxFolderId | null>(null);

  // Inline custom SFX rename & delete confirmation states
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [editingCustomName, setEditingCustomName] = useState<string>("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmRestoreAll, setConfirmRestoreAll] = useState<boolean>(false);

  // Hidden file inputs
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const newFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingReplaceTargetRef = useRef<
    | { kind: "builtin"; id: BuiltinSfxId }
    | { kind: "custom"; id: `custom:${string}` }
    | { kind: "break"; id: BuiltinBreakCueId }
    | { kind: "outro"; id: BuiltinOutroId }
    | null
  >(null);

  const syncFromStorage = () => {
    setCustomList(listCustomSfxEntries());
    setCustomFolders(listCustomSfxFolders());
    setOverrides(listBuiltinSfxOverrides());
    setBreakOverrides(listBuiltinBreakOverrides());
    setOutroOverrides(listBuiltinOutroOverrides());
  };

  useEffect(() => {
    const onChanged = () => syncFromStorage();
    window.addEventListener(SFX_LIBRARY_CHANGED_EVENT, onChanged);
    window.addEventListener(BREATH_LIBRARY_CHANGED_EVENT, onChanged);
    window.addEventListener(OUTRO_LIBRARY_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(SFX_LIBRARY_CHANGED_EVENT, onChanged);
      window.removeEventListener(BREATH_LIBRARY_CHANGED_EVENT, onChanged);
      window.removeEventListener(OUTRO_LIBRARY_CHANGED_EVENT, onChanged);
      stopLiveSfxPreview();
      stopLiveBreathCue();
      stopLiveOutro();
    };
  }, []);

  // When opening the Add Sound form while browsing a specific folder, pre-select it
  useEffect(() => {
    if (!showAddForm) return;
    if (
      activeFilter !== "all" &&
      activeFilter !== "narrator_breaks" &&
      activeFilter !== "chapter_outros" &&
      activeFilter !== "custom" &&
      activeFilter !== "overridden"
    ) {
      setNewFolderId(activeFilter);
    }
  }, [showAddForm, activeFilter]);

  useEffect(() => {
    if (!notice || notice.type !== "success") return;
    const t = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const overrideCount =
    Object.keys(overrides).length +
    Object.keys(breakOverrides).length +
    Object.keys(outroOverrides).length;

  // Count built-in + custom sounds per built-in category folder
  const builtInFolderCounts = useMemo(() => {
    const map: Record<SfxCategoryId, number> = {
      nature: 0,
      daily: 0,
      action: 0,
      horror_historical: 0,
      transport_space: 0,
    };
    for (const item of SFX_CATALOG) {
      map[item.category] += 1;
    }
    for (const c of customList) {
      if (c.folderId && BUILTIN_CATEGORY_IDS.has(c.folderId)) {
        map[c.folderId as SfxCategoryId] += 1;
      }
    }
    return map;
  }, [customList]);

  // Count custom sounds inside each user-created folder
  const customFolderCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const f of customFolders) {
      map[f.id] = 0;
    }
    for (const c of customList) {
      if (c.folderId && c.folderId.startsWith("folder:")) {
        map[c.folderId] = (map[c.folderId] || 0) + 1;
      }
    }
    return map;
  }, [customFolders, customList]);

  const activeCustomFolder = useMemo(() => {
    if (!activeFilter.startsWith("folder:")) return null;
    return customFolders.find((f) => f.id === activeFilter) || null;
  }, [activeFilter, customFolders]);

  const normalizedQuery = normalizeVi(searchQuery);

  const filteredCustom = useMemo(() => {
    if (
      activeFilter === "overridden" ||
      activeFilter === "narrator_breaks" ||
      activeFilter === "chapter_outros"
    ) {
      return [];
    }
    return customList.filter((item) => {
      if (activeFilter !== "all" && activeFilter !== "custom") {
        if (item.folderId !== activeFilter) return false;
      }
      if (!normalizedQuery) return true;
      const folderLabel = getSfxFolderLabel(item.folderId);
      return normalizeVi(
        `${item.name} ${folderLabel} ${item.mode === "ambience" ? "nen nhe" : "tieng nhan"}`
      ).includes(normalizedQuery);
    });
  }, [activeFilter, customList, normalizedQuery]);

  const filteredBreakCues = useMemo(() => {
    if (
      activeFilter !== "all" &&
      activeFilter !== "narrator_breaks" &&
      activeFilter !== "overridden"
    ) {
      return [];
    }
    return BREATH_PRESET_OPTIONS.filter((item) => {
      if (activeFilter === "overridden" && !breakOverrides[item.id]) {
        return false;
      }
      if (!normalizedQuery) return true;
      const overrideMeta = breakOverrides[item.id];
      const hay = normalizeVi(
        `${item.label} ${item.shortLabel} ${item.description} ${item.cadenceHint} am nghi ke chuyen lay hoi lat trang uong nuoc ${overrideMeta?.fileName || ""}`
      );
      return hay.includes(normalizedQuery);
    });
  }, [activeFilter, normalizedQuery, breakOverrides]);

  const filteredOutros = useMemo(() => {
    if (
      activeFilter !== "all" &&
      activeFilter !== "chapter_outros" &&
      activeFilter !== "overridden"
    ) {
      return [];
    }
    return OUTRO_MUSIC_OPTIONS.filter((item) => {
      if (activeFilter === "overridden" && !outroOverrides[item.id]) {
        return false;
      }
      if (!normalizedQuery) return true;
      const overrideMeta = outroOverrides[item.id];
      const hay = normalizeVi(
        `${item.label} ${item.shortLabel} ${item.description} ${item.genreHint} nhac ket cuoi chuong outro ${overrideMeta?.fileName || ""}`
      );
      return hay.includes(normalizedQuery);
    });
  }, [activeFilter, normalizedQuery, outroOverrides]);

  const filteredBuiltins = useMemo(() => {
    if (
      activeFilter === "custom" ||
      activeFilter === "narrator_breaks" ||
      activeFilter === "chapter_outros" ||
      activeFilter.startsWith("folder:")
    ) {
      return [];
    }
    return SFX_CATALOG.filter((item) => {
      if (activeFilter === "overridden" && !overrides[item.id]) return false;
      if (
        activeFilter !== "all" &&
        activeFilter !== "overridden" &&
        item.category !== activeFilter
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      const overrideMeta = overrides[item.id];
      const hay = normalizeVi(
        `${item.label} ${item.shortLabel} ${item.hint} ${item.keywords} ${CATEGORY_LABEL_MAP[item.category]} ${overrideMeta?.fileName || ""}`
      );
      return hay.includes(normalizedQuery);
    });
  }, [activeFilter, normalizedQuery, overrides]);

  const handleTogglePreview = (id: BuiltinSfxId | `custom:${string}`, mode: SfxMode) => {
    stopLiveBreathCue();
    stopLiveOutro();
    if (playingId === id) {
      stopLiveSfxPreview();
      setPlayingId(null);
      return;
    }
    unlockSfxAudioContext();
    setPlayingId(id);
    void playLiveSfxPreview(
      { sfxId: id, mode, level: "medium", timing: "start" },
      {
        onEnded: () => {
          setPlayingId((prev) => (prev === id ? null : prev));
        },
      }
    );
  };

  const handleToggleBreakPreview = (cueId: BuiltinBreakCueId) => {
    const key = `break:${cueId}`;
    stopLiveSfxPreview();
    stopLiveOutro();
    if (playingId === key) {
      stopLiveBreathCue();
      setPlayingId(null);
      return;
    }
    unlockBreathAudioContext();
    setPlayingId(key);
    const { promise } = playLiveBreathCueAsync({
      pauseMs: cueId === "sip-water" ? 900 : 700,
      preset: cueId,
      tone: "warm",
      seed: Date.now(),
    });
    void promise.then(() => {
      setPlayingId((prev) => (prev === key ? null : prev));
    });
  };

  const handleToggleOutroPreview = (outroId: BuiltinOutroId) => {
    const key = `outro:${outroId}`;
    stopLiveSfxPreview();
    stopLiveBreathCue();
    if (playingId === key) {
      stopLiveOutro();
      setPlayingId(null);
      return;
    }
    unlockOutroAudioContext();
    setPlayingId(key);
    playLiveOutroPreview(outroId, {
      onEnded: () => {
        setPlayingId((prev) => (prev === key ? null : prev));
      },
    });
  };

  const triggerReplaceFile = (
    target:
      | { kind: "builtin"; id: BuiltinSfxId }
      | { kind: "custom"; id: `custom:${string}` }
      | { kind: "break"; id: BuiltinBreakCueId }
      | { kind: "outro"; id: BuiltinOutroId }
  ) => {
    pendingReplaceTargetRef.current = target;
    if (replaceInputRef.current) {
      replaceInputRef.current.value = "";
      replaceInputRef.current.click();
    }
  };

  const handleReplaceInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    const target = pendingReplaceTargetRef.current;
    e.target.value = "";
    pendingReplaceTargetRef.current = null;
    if (!file || !target) return;

    const targetBusyKey =
      target.kind === "break"
        ? `break:${target.id}`
        : target.kind === "outro"
          ? `outro:${target.id}`
          : target.id;
    setBusyId(targetBusyKey);
    setNotice(null);
    try {
      if (target.kind === "outro") {
        const meta = await replaceBuiltinOutroFile(target.id, file);
        const opt = OUTRO_MUSIC_OPTIONS.find((o) => o.id === target.id);
        setNotice({
          type: "success",
          text: `Đã thay thế nhạc kết “${opt?.label || target.id}” bằng tệp ${meta.fileName} (${meta.durationSec}s).`,
        });
      } else if (target.kind === "break") {
        const meta = await replaceBuiltinBreakCueFile(target.id, file);
        const opt = BREATH_PRESET_OPTIONS.find((o) => o.id === target.id);
        setNotice({
          type: "success",
          text: `Đã thay thế âm nghỉ “${opt?.label || target.id}” bằng tệp ${meta.fileName} (${meta.durationSec}s).`,
        });
      } else if (target.kind === "builtin") {
        const meta = await replaceBuiltinSfxFile(target.id, file);
        const preset = SFX_CATALOG.find((p) => p.id === target.id);
        setNotice({
          type: "success",
          text: `Đã thay thế “${preset?.shortLabel || target.id}” bằng tệp ${meta.fileName} (${meta.durationSec}s).`,
        });
      } else {
        const updated = await replaceCustomSfxFile(target.id, file);
        setNotice({
          type: "success",
          text: `Đã cập nhật tệp âm thanh cho “${updated?.name || "Âm thanh riêng"}”.`,
        });
      }
      syncFromStorage();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Không thể thay thế tệp âm thanh.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreBuiltin = async (id: BuiltinSfxId) => {
    setBusyId(id);
    setNotice(null);
    try {
      await restoreBuiltinSfx(id);
      if (playingId === id) setPlayingId(null);
      const preset = SFX_CATALOG.find((p) => p.id === id);
      setNotice({
        type: "success",
        text: `Đã khôi phục âm gốc cho “${preset?.shortLabel || id}”.`,
      });
      syncFromStorage();
    } catch {
      setNotice({
        type: "error",
        text: "Không thể khôi phục âm gốc. Vui lòng thử lại.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreBreakCue = async (id: BuiltinBreakCueId) => {
    const key = `break:${id}`;
    setBusyId(key);
    setNotice(null);
    try {
      await restoreBuiltinBreakCue(id);
      if (playingId === key) setPlayingId(null);
      const opt = BREATH_PRESET_OPTIONS.find((o) => o.id === id);
      setNotice({
        type: "success",
        text: `Đã khôi phục âm nghỉ gốc cho “${opt?.label || id}”.`,
      });
      syncFromStorage();
    } catch {
      setNotice({
        type: "error",
        text: "Không thể khôi phục âm nghỉ gốc. Vui lòng thử lại.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreOutro = async (id: BuiltinOutroId) => {
    const key = `outro:${id}`;
    setBusyId(key);
    setNotice(null);
    try {
      await restoreBuiltinOutro(id);
      if (playingId === key) {
        stopLiveOutro();
        setPlayingId(null);
      }
      const opt = OUTRO_MUSIC_OPTIONS.find((o) => o.id === id);
      setNotice({
        type: "success",
        text: `Đã khôi phục nhạc kết gốc cho “${opt?.label || id}”.`,
      });
      syncFromStorage();
    } catch {
      setNotice({
        type: "error",
        text: "Không thể khôi phục nhạc kết gốc. Vui lòng thử lại.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreAll = async () => {
    setBusyId("__all__");
    setNotice(null);
    try {
      await Promise.all([
        restoreAllBuiltinSfxOverrides(),
        restoreAllBuiltinBreakCues(),
        restoreAllBuiltinOutros(),
      ]);
      setPlayingId(null);
      setConfirmRestoreAll(false);
      if (activeFilter === "overridden") setActiveFilter("all");
      setNotice({
        type: "success",
        text: "Đã khôi phục toàn bộ hiệu ứng, âm nghỉ và nhạc kết về bản gốc.",
      });
      syncFromStorage();
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateInlineFormFolder = () => {
    setNotice(null);
    try {
      const folder = createCustomSfxFolder(inlineFormFolderName);
      setInlineFormFolderName("");
      setShowInlineFormFolder(false);
      setNewFolderId(folder.id);
      syncFromStorage();
      setNotice({
        type: "success",
        text: `Đã tạo thư mục “${folder.name}” và chọn làm nơi lưu.`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Không thể tạo thư mục mới.",
      });
    }
  };

  const handleCreateStandaloneFolder = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const folder = createCustomSfxFolder(newStandaloneFolderName);
      setNewStandaloneFolderName("");
      setShowCreateFolderBar(false);
      setActiveFilter(folder.id);
      syncFromStorage();
      setNotice({
        type: "success",
        text: `Đã tạo thư mục riêng “${folder.name}”. Bạn có thể thêm âm thanh mới hoặc chuyển âm vào đây.`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Không thể tạo thư mục mới.",
      });
    }
  };

  const handleRenameActiveFolder = (folderId: CustomSfxFolderId) => {
    const trimmed = renamingFolderValue.trim();
    if (!trimmed) return;
    renameCustomSfxFolder(folderId, trimmed);
    setRenamingFolderId(null);
    setRenamingFolderValue("");
    syncFromStorage();
    setNotice({
      type: "success",
      text: `Đã đổi tên thư mục thành “${trimmed}”.`,
    });
  };

  const handleDeleteActiveFolder = (folderId: CustomSfxFolderId) => {
    const target = customFolders.find((f) => f.id === folderId);
    deleteCustomSfxFolder(folderId);
    setConfirmDeleteFolderId(null);
    if (activeFilter === folderId) setActiveFilter("all");
    if (newFolderId === folderId) setNewFolderId("");
    syncFromStorage();
    setNotice({
      type: "success",
      text: `Đã xóa thư mục “${target?.name || ""}”. Các âm thanh bên trong vẫn được giữ an toàn trong mục Âm thanh tự tải.`,
    });
  };

  const handleCreateCustomSfx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNewFile) {
      setNotice({
        type: "error",
        text: "Vui lòng chọn một tệp âm thanh (.mp3, .wav, .ogg hoặc .m4a).",
      });
      return;
    }

    setIsAddingNew(true);
    setNotice(null);
    try {
      const targetFolder = newFolderId || undefined;
      const entry = await importCustomSfxFile(
        selectedNewFile,
        newMode,
        newName.trim() || undefined,
        targetFolder
      );
      const folderLabel = targetFolder ? getSfxFolderLabel(targetFolder) : null;
      setNewName("");
      setNewMode("oneshot");
      setSelectedNewFile(null);
      if (newFileInputRef.current) newFileInputRef.current.value = "";
      onCloseAddForm();
      syncFromStorage();
      setNotice({
        type: "success",
        text: folderLabel
          ? `Đã thêm “${entry.name}” vào thư mục ${folderLabel}.`
          : `Đã thêm “${entry.name}” vào thư viện âm thanh cục bộ.`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Không thể nhập tệp âm thanh.",
      });
    } finally {
      setIsAddingNew(false);
    }
  };

  const handleSaveCustomRename = (customId: `custom:${string}`) => {
    const trimmed = editingCustomName.trim();
    if (!trimmed) return;
    updateCustomSfxEntry(customId, { name: trimmed });
    setEditingCustomId(null);
    setEditingCustomName("");
    syncFromStorage();
  };

  const handleToggleCustomMode = (entry: CustomSfxEntry) => {
    const nextMode: SfxMode = entry.mode === "ambience" ? "oneshot" : "ambience";
    updateCustomSfxEntry(entry.id, { mode: nextMode });
    syncFromStorage();
  };

  const handleMoveCustomToFolder = (
    entry: CustomSfxEntry,
    nextFolderValue: string
  ) => {
    const folderId = nextFolderValue
      ? (nextFolderValue as SfxFolderId)
      : null;
    updateCustomSfxEntry(entry.id, { folderId });
    syncFromStorage();
    setNotice({
      type: "success",
      text: folderId
        ? `Đã chuyển “${entry.name}” sang thư mục ${getSfxFolderLabel(folderId)}.`
        : `Đã gỡ “${entry.name}” khỏi thư mục (giữ trong Âm thanh tự tải).`,
    });
  };

  const handleDeleteCustom = async (customId: `custom:${string}`) => {
    setBusyId(customId);
    try {
      await deleteCustomSfxEntry(customId);
      if (playingId === customId) setPlayingId(null);
      setConfirmDeleteId(null);
      syncFromStorage();
      setNotice({
        type: "success",
        text: "Đã xóa âm thanh tự tải khỏi trình duyệt.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const totalVisibleCount =
    filteredBreakCues.length +
    filteredOutros.length +
    filteredCustom.length +
    filteredBuiltins.length;

  return (
    <div className="mt-6 space-y-6">
      {/* Hidden input for in-place replacement of built-in or custom SFX */}
      <input
        ref={replaceInputRef}
        type="file"
        accept="audio/*"
        onChange={handleReplaceInputChange}
        className="hidden"
      />

      {/* Add new custom sound form (collapsible drawer) */}
      {showAddForm && (
        <form
          onSubmit={handleCreateCustomSfx}
          className="rounded-lg border border-[#D8D1C5] bg-[#F3EFE7] p-5"
        >
          <div className="flex items-start justify-between gap-4 border-b border-[#E2DCD2] pb-3.5">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[#1C1917]">
                Thêm âm thanh mới vào thư viện
              </h2>
              <p className="mt-0.5 text-xs text-[#57534E]">
                Hỗ trợ .mp3, .wav, .ogg, .m4a (tối đa 10 MB) · Chọn lưu vào thư mục có sẵn hoặc tạo thư mục riêng để quản lý gọn gàng.
              </p>
            </div>
            <button
              type="button"
              onClick={onCloseAddForm}
              aria-label="Đóng biểu mẫu thêm âm thanh"
              className="rounded-md p-1 text-[#78716C] hover:bg-[#E7E1D6] hover:text-[#1C1917]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-4">
              <label
                htmlFor="new-sfx-file"
                className="block text-xs font-medium text-[#1C1917]"
              >
                Tệp âm thanh
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  id="new-sfx-file"
                  ref={newFileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setSelectedNewFile(f);
                    if (f && !newName.trim()) {
                      setNewName(f.name.replace(/\.[^.]+$/, ""));
                    }
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => newFileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#D8D1C5] bg-white px-3.5 py-2 text-xs font-medium text-[#1C1917] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A] whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {selectedNewFile ? "Đổi tệp" : "Chọn tệp từ máy"}
                </button>
                <span className="min-w-0 truncate text-xs text-[#57534E]">
                  {selectedNewFile ? selectedNewFile.name : "Chưa chọn tệp nào"}
                </span>
              </div>
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="new-sfx-name"
                className="block text-xs font-medium text-[#1C1917]"
              >
                Tên hiển thị
              </label>
              <input
                id="new-sfx-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Vd: Tiếng rút gươm, Cười ghê rợn..."
                className="mt-1.5 w-full rounded-lg border border-[#D8D1C5] bg-white px-3 py-2 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="md:col-span-4">
              <span className="block text-xs font-medium text-[#1C1917]">
                Kiểu phát
              </span>
              <div className="mt-1.5 flex rounded-lg border border-[#D8D1C5] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setNewMode("oneshot")}
                  className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    newMode === "oneshot"
                      ? "bg-[#1E3A8A] text-white"
                      : "text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  Tiếng nhấn
                </button>
                <button
                  type="button"
                  onClick={() => setNewMode("ambience")}
                  className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    newMode === "ambience"
                      ? "bg-[#1E3A8A] text-white"
                      : "text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  Âm nền nhẹ
                </button>
              </div>
            </div>

            {/* Folder selector + inline create new folder */}
            <div className="md:col-span-12">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[240px] flex-1 max-w-md">
                  <label
                    htmlFor="new-sfx-folder"
                    className="block text-xs font-medium text-[#1C1917]"
                  >
                    Lưu vào thư mục
                  </label>
                  <select
                    id="new-sfx-folder"
                    value={newFolderId}
                    onChange={(e) =>
                      setNewFolderId(e.target.value as SfxFolderId | "")
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#D8D1C5] bg-white px-3 py-2 text-xs text-[#1C1917] focus:border-[#1E3A8A] focus:outline-none"
                  >
                    <option value="">Chưa phân thư mục (Âm thanh tự tải)</option>
                    <optgroup label="Thư mục có sẵn">
                      {SFX_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </optgroup>
                    {customFolders.length > 0 && (
                      <optgroup label="Thư mục riêng của bạn">
                        {customFolders.map((folder) => (
                          <option key={folder.id} value={folder.id}>
                            {folder.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                {showInlineFormFolder ? (
                  <div className="flex flex-1 min-w-[240px] max-w-md items-center gap-2">
                    <input
                      type="text"
                      value={inlineFormFolderName}
                      onChange={(e) => setInlineFormFolderName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleCreateInlineFormFolder();
                        }
                        if (e.key === "Escape") {
                          setShowInlineFormFolder(false);
                          setInlineFormFolderName("");
                        }
                      }}
                      autoFocus
                      placeholder="Tên thư mục mới (vd: Võ hiệp, Ma mị...)"
                      className="flex-1 rounded-lg border border-[#1E3A8A] bg-white px-3 py-2 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleCreateInlineFormFolder}
                      className="rounded-lg bg-[#1E3A8A] px-3 py-2 text-xs font-medium text-white hover:bg-[#172E6E] whitespace-nowrap"
                    >
                      Tạo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowInlineFormFolder(false);
                        setInlineFormFolderName("");
                      }}
                      className="px-2 py-2 text-xs text-[#57534E] hover:text-[#1C1917] whitespace-nowrap"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowInlineFormFolder(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D1C5] bg-white px-3.5 py-2 text-xs font-medium text-[#1E3A8A] transition-colors hover:border-[#1E3A8A] whitespace-nowrap shrink-0"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    Tạo thư mục mới
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DCD2] pt-3.5">
            <p className="text-xs text-[#78716C]">
              Tiếng nhấn giới hạn 5 giây · Âm nền nhẹ lặp mượt giới hạn 12 giây · Tự động chuẩn hóa 24 kHz mono.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCloseAddForm}
                className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917] whitespace-nowrap"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isAddingNew || !selectedNewFile}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#172E6E] disabled:opacity-50 whitespace-nowrap"
              >
                {isAddingNew ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Đang chuẩn hóa...
                  </>
                ) : (
                  "Lưu vào thư viện"
                )}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Standalone quick-create folder bar */}
      {showCreateFolderBar && (
        <form
          onSubmit={handleCreateStandaloneFolder}
          className="flex flex-wrap items-center gap-3 rounded-lg border border-[#D8D1C5] bg-[#F3EFE7] px-4 py-3"
        >
          <FolderPlus className="h-4 w-4 text-[#1E3A8A] shrink-0" />
          <input
            type="text"
            value={newStandaloneFolderName}
            onChange={(e) => setNewStandaloneFolderName(e.target.value)}
            autoFocus
            placeholder="Nhập tên thư mục mới (vd: Võ thuật, Truyện ma đêm, Cảnh chiến đấu...)"
            className="min-w-[220px] flex-1 rounded-lg border border-[#D8D1C5] bg-white px-3 py-1.5 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowCreateFolderBar(false);
                setNewStandaloneFolderName("");
              }}
              className="px-2.5 py-1.5 text-xs text-[#57534E] hover:text-[#1C1917] whitespace-nowrap"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={!newStandaloneFolderName.trim()}
              className="rounded-lg bg-[#1E3A8A] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#172E6E] disabled:opacity-50 whitespace-nowrap"
            >
              Tạo thư mục
            </button>
          </div>
        </form>
      )}

      {/* Inline feedback message */}
      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
            notice.type === "error"
              ? "border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]"
              : "border-[#D8D1C5] bg-[#F3EFE7] text-[#1C1917]"
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            className="text-[#78716C] hover:text-[#1C1917] shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search bar + Built-in & Custom Folder Tabs */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[260px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tiếng động hoặc tên thư mục (vd: đá, tát, xương gãy, hét, cười ma...)"
              className="w-full rounded-lg border border-[#D8D1C5] bg-white py-2 pl-9 pr-8 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1E3A8A] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#57534E] tabular-nums">
            <span>Hiển thị {totalVisibleCount} âm thanh</span>
            {overrideCount > 0 && (
              <>
                <span aria-hidden="true" className="text-[#C7BFAF]">
                  ·
                </span>
                {confirmRestoreAll ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmRestoreAll(false)}
                      className="text-[#57534E] hover:text-[#1C1917] whitespace-nowrap"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={busyId === "__all__"}
                      onClick={() => void handleRestoreAll()}
                      className="font-medium text-[#991B1B] hover:underline whitespace-nowrap"
                    >
                      Xác nhận khôi phục {overrideCount} âm gốc
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRestoreAll(true)}
                    className="inline-flex items-center gap-1 font-medium text-[#1E3A8A] hover:underline whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Khôi phục tất cả âm gốc ({overrideCount})
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Interactive folder filter tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveFilter("all")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              activeFilter === "all"
                ? "bg-[#1E3A8A] text-white"
                : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
            }`}
          >
            Tất cả (
            {SFX_CATALOG.length +
              BREATH_PRESET_OPTIONS.length +
              OUTRO_MUSIC_OPTIONS.length +
              customList.length}
            )
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter("narrator_breaks")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              activeFilter === "narrator_breaks"
                ? "bg-[#1E3A8A] text-white"
                : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
            }`}
          >
            <Wind className="h-3.5 w-3.5 shrink-0" />
            <span>Âm nghỉ kể chuyện ({BREATH_PRESET_OPTIONS.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter("chapter_outros")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              activeFilter === "chapter_outros"
                ? "bg-[#1E3A8A] text-white"
                : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
            }`}
          >
            <Music className="h-3.5 w-3.5 shrink-0" />
            <span>Nhạc kết chương ({OUTRO_MUSIC_OPTIONS.length})</span>
          </button>

          {SFX_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveFilter(cat.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeFilter === cat.id
                  ? "bg-[#1E3A8A] text-white"
                  : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
              }`}
            >
              {cat.shortLabel} ({builtInFolderCounts[cat.id]})
            </button>
          ))}

          {/* User-created custom folder tabs */}
          {customFolders.map((folder) => {
            const active = activeFilter === folder.id;
            return (
              <button
                key={folder.id}
                type="button"
                onClick={() => setActiveFilter(folder.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? "bg-[#1E3A8A] text-white"
                    : "border border-[#D8D1C5] bg-white text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                }`}
              >
                <Folder className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {folder.name} ({customFolderCounts[folder.id] || 0})
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setActiveFilter("custom")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              activeFilter === "custom"
                ? "bg-[#1E3A8A] text-white"
                : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
            }`}
          >
            Âm thanh tự tải ({customList.length})
          </button>

          {overrideCount > 0 && (
            <button
              type="button"
              onClick={() => setActiveFilter("overridden")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeFilter === "overridden"
                  ? "bg-[#1E3A8A] text-white"
                  : "bg-[#F3EFE7] text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
              }`}
            >
              Đã thay thế ({overrideCount})
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCreateFolderBar((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-md border border-dashed border-[#C7BFAF] px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] transition-colors hover:border-[#1E3A8A] hover:bg-white whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Thư mục mới
          </button>
        </div>
      </div>

      {/* Active Custom Folder Management Strip */}
      {activeCustomFolder && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#D8D1C5] bg-[#F3EFE7]/80 px-4 py-3">
          {renamingFolderId === activeCustomFolder.id ? (
            <div className="flex flex-1 min-w-[220px] max-w-md items-center gap-2">
              <input
                type="text"
                value={renamingFolderValue}
                onChange={(e) => setRenamingFolderValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    handleRenameActiveFolder(activeCustomFolder.id);
                  }
                  if (e.key === "Escape") setRenamingFolderId(null);
                }}
                autoFocus
                className="flex-1 rounded-md border border-[#1E3A8A] bg-white px-2.5 py-1 text-xs text-[#1C1917] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleRenameActiveFolder(activeCustomFolder.id)}
                className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                Lưu tên
              </button>
              <button
                type="button"
                onClick={() => setRenamingFolderId(null)}
                className="px-2 py-1 text-xs text-[#57534E] hover:text-[#1C1917] whitespace-nowrap"
              >
                Hủy
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-[#57534E] tabular-nums">
              <Folder className="h-4 w-4 text-[#1E3A8A] shrink-0" />
              <span className="font-semibold text-[#1C1917]">
                {activeCustomFolder.name}
              </span>
              <span aria-hidden="true" className="text-[#C7BFAF]">
                ·
              </span>
              <span>Thư mục riêng</span>
              <span aria-hidden="true" className="text-[#C7BFAF]">
                ·
              </span>
              <span>{customFolderCounts[activeCustomFolder.id] || 0} âm thanh</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
            <button
              type="button"
              onClick={() => {
                setNewFolderId(activeCustomFolder.id);
                onOpenAddForm();
              }}
              className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2.5 py-1.5 font-medium text-white hover:bg-[#172E6E] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm âm vào thư mục này
            </button>

            <button
              type="button"
              onClick={() => {
                setRenamingFolderId(activeCustomFolder.id);
                setRenamingFolderValue(activeCustomFolder.name);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#D8D1C5] bg-white px-2.5 py-1.5 text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917] whitespace-nowrap"
            >
              <Pencil className="h-3.5 w-3.5" />
              Đổi tên
            </button>

            {confirmDeleteFolderId === activeCustomFolder.id ? (
              <div className="flex items-center gap-2 pl-1">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteFolderId(null)}
                  className="text-[#57534E] hover:text-[#1C1917] whitespace-nowrap"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteActiveFolder(activeCustomFolder.id)}
                  className="font-medium text-[#991B1B] hover:underline whitespace-nowrap"
                >
                  Xác nhận xóa thư mục
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteFolderId(activeCustomFolder.id)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[#78716C] hover:text-[#991B1B] whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa thư mục
              </button>
            )}
          </div>
        </div>
      )}

      {/* Sound Catalog Rows — clean archival list with hairline dividers */}
      <div className="overflow-hidden rounded-lg border border-[#E2DCD2] bg-white divide-y divide-[#EDE8DF]">
        {totalVisibleCount === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="font-serif text-base font-medium text-[#1C1917]">
              {activeCustomFolder && !searchQuery
                ? `Thư mục “${activeCustomFolder.name}” chưa có âm thanh nào`
                : activeFilter === "custom" && !searchQuery
                  ? "Chưa có âm thanh tự tải nào"
                  : "Không tìm thấy hiệu ứng phù hợp"}
            </p>
            <p className="mt-1 text-xs text-[#78716C]">
              {activeCustomFolder && !searchQuery
                ? "Bấm “Thêm âm vào thư mục này” ở phía trên hoặc chuyển các âm thanh tự tải sẵn có vào đây."
                : activeFilter === "custom" && !searchQuery
                  ? "Bấm nút “Thêm âm thanh mới” ở góc phải để tải tệp .mp3 hoặc .wav của riêng bạn."
                  : "Thử đổi từ khóa tìm kiếm hoặc chọn thư mục khác."}
            </p>
          </div>
        ) : (
          <>
            {/* Narrator break cues section (Lấy hơi · Lật trang sách · Uống nước) */}
            {filteredBreakCues.map((item) => {
              const rowKey = `break:${item.id}`;
              const isPlaying = playingId === rowKey;
              const isBusy = busyId === rowKey;
              const overrideMeta = breakOverrides[item.id];

              return (
                <div
                  key={rowKey}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#FBF9F5]"
                >
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium text-[#1C1917] truncate">
                      {item.label}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#78716C] tabular-nums">
                      <span>Âm nghỉ kể chuyện</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.cadenceHint}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.description}</span>
                      {overrideMeta && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#1E3A8A]">
                            Đã thay bằng {overrideMeta.fileName}
                            {overrideMeta.durationSec > 0
                              ? ` (${overrideMeta.durationSec.toFixed(1)}s)`
                              : ""}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleBreakPreview(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        isPlaying
                          ? "border-[#1E3A8A] bg-[#1E3A8A] text-white"
                          : "border-[#D8D1C5] bg-[#FBF9F5] text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                      }`}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          Dừng
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" />
                          Nghe thử
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        triggerReplaceFile({ kind: "break", id: item.id })
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DCD2] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Thay thế
                    </button>

                    {overrideMeta && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRestoreBreakCue(item.id)}
                        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#991B1B] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Khôi phục gốc
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Chapter-ending music stingers section (Nhạc kết chương) */}
            {filteredOutros.map((item) => {
              const rowKey = `outro:${item.id}`;
              const isPlaying = playingId === rowKey;
              const isBusy = busyId === rowKey;
              const overrideMeta = outroOverrides[item.id];

              return (
                <div
                  key={rowKey}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#FBF9F5]"
                >
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium text-[#1C1917] truncate">
                      {item.label}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#78716C] tabular-nums">
                      <span>Nhạc kết chương</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.genreHint}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {overrideMeta
                          ? `${overrideMeta.durationSec.toFixed(1)}s`
                          : item.durationHint}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.description}</span>
                      {overrideMeta && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#1E3A8A]">
                            Đã thay bằng {overrideMeta.fileName}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleOutroPreview(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        isPlaying
                          ? "border-[#1E3A8A] bg-[#1E3A8A] text-white"
                          : "border-[#D8D1C5] bg-[#FBF9F5] text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                      }`}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          Dừng
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" />
                          Nghe thử
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        triggerReplaceFile({ kind: "outro", id: item.id })
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DCD2] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Thay thế
                    </button>

                    {overrideMeta && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRestoreOutro(item.id)}
                        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#991B1B] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Khôi phục gốc
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* User-uploaded custom sounds section */}
            {filteredCustom.map((entry) => {
              const isPlaying = playingId === entry.id;
              const isBusy = busyId === entry.id;
              const isEditing = editingCustomId === entry.id;
              const folderLabel = entry.folderId
                ? getSfxFolderLabel(entry.folderId)
                : null;

              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#FBF9F5]"
                >
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2 max-w-md">
                        <input
                          type="text"
                          value={editingCustomName}
                          onChange={(e) => setEditingCustomName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveCustomRename(entry.id);
                            if (e.key === "Escape") setEditingCustomId(null);
                          }}
                          autoFocus
                          className="w-full rounded-md border border-[#1E3A8A] bg-white px-2.5 py-1 text-sm text-[#1C1917] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveCustomRename(entry.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Lưu
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCustomId(null)}
                          className="px-2 py-1 text-xs text-[#57534E] hover:text-[#1C1917] whitespace-nowrap"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-baseline gap-2 min-w-0">
                        <h3 className="text-sm font-medium text-[#1C1917] truncate">
                          {entry.name}
                        </h3>
                      </div>
                    )}

                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#78716C] tabular-nums">
                      <span className="font-medium text-[#1E3A8A]">Âm thanh tự tải</span>
                      {folderLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Thư mục: {folderLabel}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>
                        {entry.mode === "ambience" ? "Âm nền nhẹ (lặp)" : "Tiếng nhấn"}
                      </span>
                      {typeof entry.durationSec === "number" && entry.durationSec > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{entry.durationSec.toFixed(1)}s</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTogglePreview(entry.id, entry.mode)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        isPlaying
                          ? "border-[#1E3A8A] bg-[#1E3A8A] text-white"
                          : "border-[#D8D1C5] bg-[#FBF9F5] text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                      }`}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          Dừng
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" />
                          Nghe thử
                        </>
                      )}
                    </button>

                    {/* Quick move folder dropdown */}
                    <select
                      aria-label={`Chọn thư mục cho ${entry.name}`}
                      value={entry.folderId || ""}
                      onChange={(e) =>
                        handleMoveCustomToFolder(entry, e.target.value)
                      }
                      className="max-w-[165px] rounded-md border border-[#E2DCD2] bg-white px-2 py-1.5 text-xs text-[#57534E] hover:border-[#1E3A8A] focus:border-[#1E3A8A] focus:outline-none"
                    >
                      <option value="">Chưa phân thư mục</option>
                      <optgroup label="Thư mục có sẵn">
                        {SFX_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.shortLabel}
                          </option>
                        ))}
                      </optgroup>
                      {customFolders.length > 0 && (
                        <optgroup label="Thư mục riêng">
                          {customFolders.map((folder) => (
                            <option key={folder.id} value={folder.id}>
                              {folder.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>

                    <button
                      type="button"
                      onClick={() => handleToggleCustomMode(entry)}
                      className="rounded-md border border-[#E2DCD2] bg-white px-2.5 py-1.5 text-xs text-[#57534E] transition-colors hover:border-[#1C1917] hover:text-[#1C1917] whitespace-nowrap"
                    >
                      {entry.mode === "ambience" ? "Đổi sang nhấn" : "Đổi sang nền"}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        triggerReplaceFile({ kind: "custom", id: entry.id })
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DCD2] bg-white px-2.5 py-1.5 text-xs text-[#57534E] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Thay tệp
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingCustomId(entry.id);
                        setEditingCustomName(entry.name);
                      }}
                      aria-label={`Đổi tên ${entry.name}`}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-[#57534E] hover:bg-[#F3EFE7] hover:text-[#1C1917] whitespace-nowrap"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Sửa tên
                    </button>

                    {confirmDeleteId === entry.id ? (
                      <div className="flex items-center gap-2 pl-1 text-xs">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[#57534E] hover:text-[#1C1917] whitespace-nowrap"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteCustom(entry.id)}
                          className="font-medium text-[#991B1B] hover:underline whitespace-nowrap"
                        >
                          Xác nhận xóa
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(entry.id)}
                        aria-label={`Xóa ${entry.name}`}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-[#78716C] hover:text-[#991B1B] whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Built-in 48 studio-mastered sounds */}
            {filteredBuiltins.map((item) => {
              const overrideMeta = overrides[item.id];
              const isPlaying = playingId === item.id;
              const isBusy = busyId === item.id;

              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#FBF9F5]"
                >
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium text-[#1C1917] truncate">
                      {item.label}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#78716C]">
                      <span>{CATEGORY_LABEL_MAP[item.category]}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.mode === "ambience" ? "Âm nền nhẹ" : "Tiếng nhấn"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.hint}</span>
                      {overrideMeta && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#1E3A8A] tabular-nums">
                            Đã thay bằng {overrideMeta.fileName}
                            {overrideMeta.durationSec > 0
                              ? ` (${overrideMeta.durationSec.toFixed(1)}s)`
                              : ""}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTogglePreview(item.id, item.mode)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        isPlaying
                          ? "border-[#1E3A8A] bg-[#1E3A8A] text-white"
                          : "border-[#D8D1C5] bg-[#FBF9F5] text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                      }`}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          Dừng
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" />
                          Nghe thử
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        triggerReplaceFile({ kind: "builtin", id: item.id })
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DCD2] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] transition-colors hover:border-[#1E3A8A] hover:text-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Thay thế
                    </button>

                    {overrideMeta && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRestoreBuiltin(item.id)}
                        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#991B1B] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Khôi phục gốc
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
