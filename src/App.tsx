import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { Episode, EpisodeRadioWrap, Story, TtsModelId } from "./types";
import { loadStories, saveStories } from "./utils/storage";
import { useStoryPlayer } from "./hooks/useStoryPlayer";
import { AppView, TopBar } from "./components/TopBar";
import { ReaderView } from "./components/ReaderView";
import { CreateStoryView } from "./components/CreateStoryView";
import { LibraryView } from "./components/LibraryView";
import { AudioPlayerBar } from "./components/AudioPlayerBar";
import { AccountModal } from "./components/AccountModal";
import { AdminPanel } from "./components/AdminPanel";
import { SiteFooter } from "./components/SiteFooter";
import { RadioWrapDrawer } from "./components/RadioWrapDrawer";
import { NightTheaterModal } from "./components/NightTheaterModal";
import { useAuth } from "./contexts/AuthContext";

const PLAYBACK_RATES = [0.85, 1.0, 1.15, 1.25];

export default function App() {
  const { isAdmin, openAccountModal } = useAuth();
  const [stories, setStories] = useState<Story[]>(() => loadStories());
  const [activeStoryId, setActiveStoryId] = useState<string>(
    () => loadStories()[0]?.id || ""
  );
  const [activeView, setActiveView] = useState<AppView>("reader");
  const [libraryTab, setLibraryTab] = useState<"stories" | "sfx">("stories");
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [showRadioWrap, setShowRadioWrap] = useState<boolean>(false);
  const [showTheaterMode, setShowTheaterMode] = useState<boolean>(false);

  useEffect(() => {
    saveStories(stories);
  }, [stories]);

  useEffect(() => {
    if (activeView === "admin" && !isAdmin) {
      setActiveView("reader");
    }
  }, [activeView, isAdmin]);

  const activeStory =
    stories.find((s) => s.id === activeStoryId) || stories[0] || null;

  const activeEpisode: Episode | null =
    activeStory?.episodes.find((ep) => ep.id === activeStory.activeEpisodeId) ||
    activeStory?.episodes[0] ||
    null;

  const handlePinCharacterModel = useCallback(
    (characterId: string, modelId: TtsModelId) => {
      if (!activeStory?.id) return;
      const targetStoryId = activeStory.id;
      setStories((prevList) =>
        prevList.map((s) => {
          if (s.id !== targetStoryId) return s;
          const existing = s.characters.find((c) => c.id === characterId);
          if (!existing || existing.lockedTtsModel === modelId) return s;
          return {
            ...s,
            characters: s.characters.map((c) =>
              c.id === characterId ? { ...c, lockedTtsModel: modelId } : c
            ),
            updatedAt: Date.now(),
          };
        })
      );
    },
    [activeStory?.id]
  );

  const player = useStoryPlayer(
    activeStory,
    activeEpisode,
    handlePinCharacterModel
  );

  const handleNavigate = (view: AppView) => {
    if (view === "library") {
      setLibraryTab("stories");
    }
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenSoundLibrary = () => {
    setLibraryTab("sfx");
    setActiveView("library");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleUpdateActiveStory = (updater: (prev: Story) => Story) => {
    if (!activeStory) return;
    setStories((prevList) =>
      prevList.map((s) => (s.id === activeStory.id ? updater(s) : s))
    );
  };

  const handleSelectEpisode = (episodeId: string) => {
    handleUpdateActiveStory((prev) => ({
      ...prev,
      activeEpisodeId: episodeId,
    }));
  };

  const handleUpdateActiveEpisodeRadioWrap = (nextWrap: EpisodeRadioWrap) => {
    if (!activeEpisode) return;
    handleUpdateActiveStory((prev) => ({
      ...prev,
      episodes: prev.episodes.map((ep) =>
        ep.id === activeEpisode.id
          ? { ...ep, radioWrap: nextWrap, updatedAt: Date.now() }
          : ep
      ),
      updatedAt: Date.now(),
    }));
  };

  const handleStoryCreated = (newStory: Story) => {
    player.stopAudio();
    setStories((prev) => [newStory, ...prev]);
    setActiveStoryId(newStory.id);
    setActiveView("reader");
  };

  const handleSelectStory = (storyId: string) => {
    setActiveStoryId(storyId);
    setActiveView("reader");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDeleteStory = (storyId: string) => {
    if (stories.length <= 1) return;
    const remaining = stories.filter((s) => s.id !== storyId);
    setStories(remaining);
    if (activeStoryId === storyId && remaining[0]) {
      setActiveStoryId(remaining[0].id);
    }
  };

  const handleCyclePlaybackRate = () => {
    const idx = PLAYBACK_RATES.indexOf(player.playbackRate);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    player.setPlaybackRate(next);
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-[#F2EDE4] text-[#1C1917]">
      {/* Subtle Ambient Chromatic Refraction Backdrop for Liquid Glass surfaces */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="animate-header-orb-lapis absolute -top-28 -left-24 h-[30rem] w-[36rem] rounded-full blur-3xl opacity-45"
          style={{
            background:
              "radial-gradient(circle, rgba(30, 58, 138, 0.14) 0%, rgba(30, 58, 138, 0) 70%)",
          }}
        />
        <div
          className="animate-header-orb-amber absolute top-[28%] -right-24 h-[28rem] w-[34rem] rounded-full blur-3xl opacity-55"
          style={{
            background:
              "radial-gradient(circle, rgba(217, 119, 6, 0.13) 0%, rgba(217, 119, 6, 0) 72%)",
          }}
        />
        <div
          className="absolute -bottom-28 left-[22%] h-[26rem] w-[38rem] rounded-full blur-3xl opacity-40"
          style={{
            background:
              "radial-gradient(circle, rgba(30, 58, 138, 0.1) 0%, rgba(30, 58, 138, 0) 72%)",
          }}
        />
      </div>

      <TopBar
        activeView={activeView}
        focusMode={focusMode}
        onToggleFocusMode={() => setFocusMode((prev) => !prev)}
        onNavigate={handleNavigate}
        onCreateNew={() => handleNavigate("create")}
      />

      {player.infoNotice && (
        <div className="mx-auto w-full max-w-[1340px] px-5 pt-4 sm:px-8">
          <div
            role="status"
            className="animate-dropdown-enter flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#D8D1C5] bg-[#F3EFE7] px-4 py-2.5 text-xs text-[#1C1917] sm:text-sm"
          >
            <span>{player.infoNotice}</span>
            <div className="flex items-center gap-2 shrink-0">
              {player.infoNotice.includes("điểm") && (
                <button
                  type="button"
                  onClick={() => openAccountModal()}
                  className="rounded-md border border-[#D8D1C5] bg-[#FBF9F5] px-2.5 py-1 text-xs font-medium text-[#1C1917] hover:border-[#1E3A8A] hover:text-[#1E3A8A]"
                >
                  Xem ví điểm
                </button>
              )}
              {player.voiceMode === "browser" && (
                <button
                  type="button"
                  onClick={() => player.setVoiceMode("ai")}
                  className="rounded-md border border-[#1E3A8A]/30 bg-[#FBF9F5] px-2.5 py-1 text-xs font-medium text-[#1E3A8A] hover:border-[#1E3A8A]"
                >
                  Thử lại giọng AI
                </button>
              )}
              <button
                type="button"
                onClick={() => player.setInfoNotice(null)}
                aria-label="Đóng thông báo"
                className="rounded p-1 text-[#57534E] hover:bg-[#EAE4D9] hover:text-[#1C1917]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {player.errorMessage && (
        <div className="mx-auto w-full max-w-[1340px] px-5 pt-4 sm:px-8">
          <div
            role="alert"
            className="animate-dropdown-enter flex items-center justify-between gap-4 rounded-lg border border-[#991B1B]/25 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
          >
            <span>{player.errorMessage}</span>
            <button
              type="button"
              onClick={() => player.setErrorMessage(null)}
              aria-label="Đóng thông báo lỗi"
              className="rounded p-1 hover:bg-[#991B1B]/10 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        <div key={activeView} className="animate-page-enter">
          {activeView === "reader" && activeStory && activeEpisode && (
            <ReaderView
              story={activeStory}
              activeEpisode={activeEpisode}
              focusMode={focusMode}
              activeIndex={player.activeIndex}
              isPlaying={player.isPlaying}
              loadingSegmentId={player.loadingSegmentId}
              cachedSegmentIds={player.cachedSegmentIds}
              voiceMode={player.voiceMode}
              breathPreset={player.breathPreset}
              autoMixCues={player.autoMixCues}
              sfxEnabled={player.sfxEnabled}
              outroPreset={player.outroPreset}
              customBreathName={player.customBreathName}
              customOutroName={player.customOutroName}
              totalBatchCount={player.totalBatchCount}
              uncachedBatchCount={player.uncachedBatchCount}
              batchGenProgress={player.batchGenProgress}
              previewingCharId={player.previewingCharId}
              syncingCharId={player.syncingCharId}
              onSelectEpisode={handleSelectEpisode}
              onPlaySegment={(idx) => player.playSegmentAt(idx, true)}
              onTogglePlayPause={player.togglePlayPause}
              onStopAudio={player.stopAudio}
              onUpdateStory={handleUpdateActiveStory}
              onPreviewCharacter={player.previewCharacterVoice}
              onRegenerateCharacterAudio={player.regenerateCharacterAudio}
              onSelectBreathPreset={player.setBreathPreset}
              onToggleAutoMixCue={player.toggleAutoMixCue}
              onToggleSfxEnabled={player.setSfxEnabled}
              onSelectOutroPreset={player.setOutroPreset}
              onUploadCustomBreath={player.uploadCustomBreathFile}
              onUploadCustomOutro={player.uploadCustomOutroFile}
              onPreSynthesizeEpisode={player.preSynthesizeEpisodeByCharacter}
              onCancelBatchGeneration={player.cancelBatchGeneration}
              onOpenRadioWrap={() => setShowRadioWrap(true)}
            />
          )}

          {activeView === "create" && (
            <CreateStoryView
              onStoryCreated={handleStoryCreated}
              onCancel={() => handleNavigate("reader")}
            />
          )}

          {activeView === "library" && (
            <LibraryView
              stories={stories}
              activeStoryId={activeStory?.id || ""}
              initialTab={libraryTab}
              onSelectStory={handleSelectStory}
              onDeleteStory={handleDeleteStory}
              onCreateNew={() => handleNavigate("create")}
            />
          )}

          {activeView === "admin" && isAdmin && <AdminPanel />}
        </div>
      </main>

      <SiteFooter
        activeView={activeView}
        storyCount={stories.length}
        onNavigate={handleNavigate}
        onOpenSoundLibrary={handleOpenSoundLibrary}
      />

      {activeStory && activeEpisode && activeView === "reader" && (
        <AudioPlayerBar
          story={activeStory}
          activeEpisode={activeEpisode}
          activeIndex={player.activeIndex}
          isPlaying={player.isPlaying}
          playbackPhase={player.playbackPhase}
          loadingSegmentId={player.loadingSegmentId}
          loadingNote={player.loadingNote}
          voiceMode={player.voiceMode}
          uncachedBatchCount={player.uncachedBatchCount}
          playbackRate={player.playbackRate}
          currentTime={player.currentTime}
          duration={player.duration}
          exportProgress={player.exportProgress}
          readyDownload={player.readyDownload}
          errorMessage={player.errorMessage}
          onChangeVoiceMode={player.setVoiceMode}
          onTogglePlayPause={player.togglePlayPause}
          onPrevious={player.playPrevious}
          onNext={player.playNext}
          onCyclePlaybackRate={handleCyclePlaybackRate}
          onExportWav={player.exportFullWav}
          onCancelExport={player.cancelExport}
          onClearReadyDownload={player.clearReadyDownload}
          onDismissError={() => player.setErrorMessage(null)}
          onOpenTheaterMode={() => setShowTheaterMode(true)}
        />
      )}

      {activeStory && activeEpisode && (
        <RadioWrapDrawer
          open={showRadioWrap}
          story={activeStory}
          activeEpisode={activeEpisode}
          outroPreset={player.outroPreset}
          customOutroName={player.customOutroName}
          isPlaying={player.isPlaying}
          playbackPhase={player.playbackPhase}
          loadingSegmentId={player.loadingSegmentId}
          onClose={() => setShowRadioWrap(false)}
          onUpdateRadioWrap={handleUpdateActiveEpisodeRadioWrap}
          onPreviewWrap={(kind) =>
            void player.playRadioWrapClip(kind, { continueToStory: false })
          }
          onStopAudio={player.stopAudio}
          onOpenTheaterMode={() => setShowTheaterMode(true)}
        />
      )}

      {activeStory && activeEpisode && (
        <NightTheaterModal
          open={showTheaterMode}
          story={activeStory}
          activeEpisode={activeEpisode}
          activeIndex={player.activeIndex}
          isPlaying={player.isPlaying}
          playbackPhase={player.playbackPhase}
          voiceMode={player.voiceMode}
          loadingSegmentId={player.loadingSegmentId}
          loadingNote={player.loadingNote}
          playbackRate={player.playbackRate}
          currentTime={player.currentTime}
          duration={player.duration}
          isExporting={player.exportProgress.active}
          readAudioEnergy={player.readAudioEnergy}
          onClose={() => setShowTheaterMode(false)}
          onTogglePlayPause={player.togglePlayPause}
          onPlayFromStart={player.playEpisodeFromStart}
          onPrevious={player.playPrevious}
          onNext={player.playNext}
          onCyclePlaybackRate={handleCyclePlaybackRate}
          onExportWav={player.exportFullWav}
          onOpenRadioEditor={() => setShowRadioWrap(true)}
        />
      )}

      <AccountModal onOpenAdmin={() => handleNavigate("admin")} />
    </div>
  );
}
