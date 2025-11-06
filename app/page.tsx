"use client";
import { useEffect, useState, useRef, useCallback, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams, useRouter } from "next/navigation";
import type { HMSPrebuiltRefType } from "@100mslive/roomkit-react";
import RoomLanding from "./components/RoomLanding";
import ShareLinkModal from "./components/ShareLinkModal";

const HMSPrebuilt = dynamic(
  async () => {
    try {
      return (await import("@100mslive/roomkit-react")).HMSPrebuilt;
    } catch (error) {
      console.error("Failed to load HMSPrebuilt:", error);
      // Retry loading the chunk
      if (error instanceof Error && error.message.includes("ChunkLoadError")) {
        window.location.reload();
      }
      throw error;
    }
  },
  { 
    ssr: false, // ✅ stops SSR issues
    loading: () => (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <div className="text-lg mb-4">Loading video call...</div>
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto"></div>
        </div>
      </div>
    ),
  }
);

function MeetingPageContent() {
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [isJoined, setIsJoined] = useState(false);
  const [shareableLink, setShareableLink] = useState<string | null>(null);
  const [chunkError, setChunkError] = useState<string | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  // Ref for HMSPrebuilt component - React 19 compatible
  // Note: Warning about element.ref may come from the 100ms library itself
  const hmsRef = useRef<HMSPrebuiltRefType>(null);
  const searchParams = useSearchParams();
  const router = useRouter();

  // Prevent hydration errors by only rendering client-side
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Handle chunk loading errors globally
  useEffect(() => {
    const handleChunkError = (event: ErrorEvent) => {
      if (event.error?.message?.includes("ChunkLoadError") || event.error?.name === "ChunkLoadError") {
        console.error("ChunkLoadError detected, reloading page...");
        setChunkError("Failed to load resources. Reloading page...");
        setTimeout(() => {
          window.location.reload();
        }, 2000);
      }
    };

    window.addEventListener("error", handleChunkError);
    return () => window.removeEventListener("error", handleChunkError);
  }, []);

  const joinRoom = useCallback(async (roomId?: string) => {
    setIsLoading(true);
    setError(null);
    
    try {
      const urlRoomId = roomId || searchParams.get("room");
      let targetRoomId: string;

      if (urlRoomId) {
        // Join existing room
        console.log("Joining room:", urlRoomId);
        targetRoomId = urlRoomId;
      } else {
        // Create new room
        const roomRes = await fetch("/api/get-or-create-room", { method: "POST" });
        if (!roomRes.ok) {
          const errorData = await roomRes.json().catch(() => ({}));
          throw new Error(
            `Failed to create room: ${roomRes.statusText}. ${JSON.stringify(errorData)}`
          );
        }

      const roomData = await roomRes.json();
        if (!roomData.id) {
          throw new Error("Room creation failed: No room ID returned");
        }

        targetRoomId = roomData.id;
        const shareLink = `${window.location.origin}?room=${targetRoomId}`;
        setShareableLink(shareLink);
        setShowShareModal(true);
      }

      // Generate room code
      const role = "host";
      const codeRes = await fetch("/api/generate-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room_id: targetRoomId, role }),
      });

      if (!codeRes.ok) {
        const errorData = await codeRes.json().catch(() => ({}));
        throw new Error(
          `Failed to generate code: ${codeRes.statusText}. ${JSON.stringify(errorData)}`
        );
      }

      const codeData = await codeRes.json();
      let code: string | null = null;
      
      if (codeData.data?.[0]?.code) {
        code = codeData.data[0].code;
      } else if (codeData.code) {
        code = codeData.code;
      } else if (typeof codeData === "string") {
        code = codeData;
      }

      if (!code) {
        throw new Error("Code generation failed: No code returned in response");
      }

      setRoomCode(code);
    } catch (err) {
      console.error("Error joining room:", err);
      setError(err instanceof Error ? err.message : "Unknown error");
      setIsLoading(false);
    }
  }, [searchParams]);

  // Auto-join if room ID is in URL
  useEffect(() => {
    const urlRoomId = searchParams.get("room");
    if (urlRoomId && !roomCode && !isLoading) {
      joinRoom();
    }
  }, [searchParams, roomCode, isLoading, joinRoom]);

  // Auto-enable video and audio tracks after joining
  useEffect(() => {
    if (!isJoined) return;
    
    const currentRef = hmsRef.current;
    if (!currentRef?.hmsActions || !currentRef?.hmsStore) return;

    let retryCount = 0;
    const maxRetries = 20; // Increased retries
    let timeoutId: NodeJS.Timeout | null = null;
    let intervalId: NodeJS.Timeout | null = null;

    const enableTracks = async () => {
      try {
        const ref = hmsRef.current;
        if (!ref?.hmsActions || !ref?.hmsStore) {
          retryCount++;
          if (retryCount < maxRetries) {
            timeoutId = setTimeout(enableTracks, 500);
          }
          return;
        }
        
        const { hmsActions, hmsStore } = ref;
        
        // Try to get local peer from store using different methods
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const storeState = hmsStore.getState((state: any) => state);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const localPeer = storeState?.hmsStates?.localPeer || storeState?.localPeer;
        
        if (!localPeer) {
          retryCount++;
          if (retryCount < maxRetries) {
            timeoutId = setTimeout(enableTracks, 500);
          } else {
            console.warn("Max retries reached - tracks may not be available yet");
          }
          return;
        }
        
        // Get video and audio tracks
        const videoTrack = localPeer.videoTrack;
        const audioTrack = localPeer.audioTrack;
        
        // Enable video track
        if (videoTrack?.id) {
          try {
            await hmsActions.setEnabledTrack(videoTrack.id, true);
            console.log("✅ Video track enabled");
          } catch (videoError) {
            console.warn("Failed to enable video:", videoError);
          }
        } else if (videoTrack) {
          // Try alternative method
          try {
            await hmsActions.setEnabledTrack(videoTrack, true);
            console.log("✅ Video track enabled (alternative method)");
          } catch (videoError) {
            console.warn("Failed to enable video (alternative):", videoError);
          }
        }
        
        // Enable audio track
        if (audioTrack?.id) {
          try {
            await hmsActions.setEnabledTrack(audioTrack.id, true);
            console.log("✅ Audio track enabled");
          } catch (audioError) {
            console.warn("Failed to enable audio:", audioError);
          }
        } else if (audioTrack) {
          // Try alternative method
          try {
            await hmsActions.setEnabledTrack(audioTrack, true);
            console.log("✅ Audio track enabled (alternative method)");
          } catch (audioError) {
            console.warn("Failed to enable audio (alternative):", audioError);
          }
        }
        
        // If tracks don't exist, try using toggle methods
        if (!videoTrack && !audioTrack) {
          try {
            // Try to enable tracks using toggle methods if available
            if (typeof hmsActions.setEnabledTrack === "function") {
              // Wait a bit more and retry
              retryCount++;
              if (retryCount < maxRetries) {
                timeoutId = setTimeout(enableTracks, 1000);
              }
            }
          } catch (error) {
            console.warn("Tracks not ready yet, will retry:", error);
            retryCount++;
            if (retryCount < maxRetries) {
              timeoutId = setTimeout(enableTracks, 1000);
            }
          }
        }
      } catch (error) {
        console.error("Error enabling tracks:", error);
        retryCount++;
        if (retryCount < maxRetries) {
          timeoutId = setTimeout(enableTracks, 1000);
        }
      }
    };

    // Start trying to enable tracks after a short delay
    timeoutId = setTimeout(enableTracks, 2000);
    
    // Also set up an interval to periodically check
    intervalId = setInterval(() => {
      if (retryCount < maxRetries) {
        enableTracks();
      }
    }, 2000);
    
    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      if (intervalId) clearInterval(intervalId);
    };
  }, [isJoined]);

  const handleCreateRoom = () => {
    router.push("/");
    joinRoom();
  };

  const handleJoinRoom = (roomId: string) => {
    router.push(`/?room=${roomId}`);
    joinRoom(roomId);
  };

  // Prevent hydration errors - only render after mount
  if (!isMounted) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50">
        <div className="text-center space-y-4">
          <div className="text-lg font-semibold text-gray-700">Loading...</div>
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
        </div>
      </div>
    );
  }

  // Show landing page if no room code and not loading from URL
  if (!roomCode && !searchParams.get("room")) {
    return (
      <>
        <RoomLanding onCreateRoom={handleCreateRoom} onJoinRoom={handleJoinRoom} />
        {error && (
          <div className="fixed bottom-4 right-4 bg-red-600 text-white px-6 py-3 rounded-lg shadow-lg z-50" suppressHydrationWarning>
            {error}
          </div>
        )}
      </>
    );
  }

  if (chunkError) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50" suppressHydrationWarning>
        <div className="text-center space-y-4">
          <div className="text-lg font-semibold text-red-600">{chunkError}</div>
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto"></div>
        </div>
      </div>
    );
  }

  if (!roomCode && isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50" suppressHydrationWarning>
        <div className="text-center space-y-4">
          <div className="text-lg font-semibold text-gray-700">Joining meeting...</div>
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
        </div>
      </div>
    );
  }

  if (!roomCode) return null;

  return (
    <>
      <div style={{ height: "100vh", position: "relative" }}>
        {/* Share Link Button */}
        {shareableLink && (
          <button
            onClick={() => setShowShareModal(true)}
            className="absolute top-4 right-4 z-50 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg shadow-lg flex items-center gap-2 font-semibold transition-colors"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
              />
            </svg>
            Share Link
          </button>
        )}

        <HMSPrebuilt
          ref={hmsRef}
          roomCode={roomCode}
          onJoin={async () => {
            console.log("✅ Successfully joined the room!");
            setIsJoined(true);
            setIsLoading(false);
            
            // Try to enable tracks immediately after join
            // Wait a bit for tracks to initialize
            setTimeout(async () => {
              const ref = hmsRef.current;
              if (ref?.hmsActions && ref?.hmsStore) {
                try {
                  const { hmsActions, hmsStore } = ref;
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const storeState = hmsStore.getState((state: any) => state);
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const localPeer = storeState?.hmsStates?.localPeer || storeState?.localPeer;
                  
                  if (localPeer) {
                    const videoTrack = localPeer.videoTrack;
                    const audioTrack = localPeer.audioTrack;
                    
                    if (videoTrack?.id) {
                      try {
                        await hmsActions.setEnabledTrack(videoTrack.id, true);
                        console.log("✅ Video enabled on join");
                      } catch (e) {
                        console.warn("Video enable on join failed:", e);
                      }
                    }
                    
                    if (audioTrack?.id) {
                      try {
                        await hmsActions.setEnabledTrack(audioTrack.id, true);
                        console.log("✅ Audio enabled on join");
                      } catch (e) {
                        console.warn("Audio enable on join failed:", e);
                      }
                    }
                  }
                } catch (error) {
                  console.warn("Failed to enable tracks on join:", error);
                }
              }
            }, 2000);
          }}
          onLeave={() => {
            console.log("Left the room");
            setIsJoined(false);
            setRoomCode(null);
            router.push("/");
          }}
        />
    </div>

      {/* Share Link Modal */}
      {showShareModal && shareableLink && (
        <ShareLinkModal
          shareableLink={shareableLink}
          onClose={() => setShowShareModal(false)}
        />
      )}
    </>
  );
}

export default function MeetingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-screen bg-gray-50">
          <div className="text-center space-y-4">
            <div className="text-lg font-semibold text-gray-700">Loading...</div>
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
          </div>
        </div>
      }
    >
      <MeetingPageContent />
    </Suspense>
  );
}
