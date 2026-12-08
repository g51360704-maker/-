import * as THREE from 'three';
import * as xb from 'xrblocks';
import { resolvePlayableVideoUrl } from '../services/storageProvider';
import type { VideoItem } from '../types';

export interface SpatialSceneCallbacks {
  onNextVideo: () => void;
  onPrevVideo: () => void;
  onToggleLike: () => void;
  onToggleBookmark: () => void;
  onSessionChange: (active: boolean) => void;
}

/**
 * XR Blocks 3D Spatial Short-Video Stage & Semantic Spatial UI Card.
 */
export class SmartVideoScene extends xb.Script {
  private callbacks: SpatialSceneCallbacks;
  private videoElement: HTMLVideoElement;
  private videoTexture: THREE.VideoTexture;
  private screenMesh!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private frameMesh!: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private stageGroup = new THREE.Group();
  private controlCard!: xb.UICard;

  private titleText!: xb.UIText;
  private authorText!: xb.UIText;
  private statsText!: xb.UIText;
  private playButton!: xb.UIButton;
  private likeButton!: xb.UIButton;
  private saveButton!: xb.UIButton;
  private currentVideoId: string | null = null;
  private currentLiked = false;
  private currentBookmarked = false;

  constructor(callbacks: SpatialSceneCallbacks) {
    super();
    this.callbacks = callbacks;

    this.videoElement = document.createElement('video');
    this.videoElement.crossOrigin = 'anonymous';
    this.videoElement.loop = true;
    this.videoElement.playsInline = true;
    this.videoElement.muted = false;

    this.videoTexture = new THREE.VideoTexture(this.videoElement);
    this.videoTexture.colorSpace = THREE.SRGBColorSpace;
    this.videoTexture.minFilter = THREE.LinearFilter;
    this.videoTexture.magFilter = THREE.LinearFilter;
  }

  init() {
    this.add(new THREE.HemisphereLight(0xffffff, 0x18181f, 2.4));
    const crimsonRim = new THREE.PointLight(0xff1e42, 4, 4);
    crimsonRim.position.set(0.6, 1.8, -0.7);
    this.add(crimsonRim);

    const screenWidth = 0.54;
    const screenHeight = 0.96;

    const frameGeo = new THREE.BoxGeometry(screenWidth + 0.04, screenHeight + 0.04, 0.03);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x0b0b0f,
      metalness: 0.75,
      roughness: 0.25,
      emissive: 0x3b0712,
      emissiveIntensity: 0.65,
    });
    this.frameMesh = new THREE.Mesh(frameGeo, frameMat);
    this.frameMesh.position.z = -0.02;

    const screenGeo = new THREE.PlaneGeometry(screenWidth, screenHeight);
    const screenMat = new THREE.MeshBasicMaterial({
      map: this.videoTexture,
      color: 0xffffff,
    });
    this.screenMesh = new THREE.Mesh(screenGeo, screenMat);
    this.screenMesh.name = 'Spatial Video Screen';

    this.stageGroup.add(this.frameMesh, this.screenMesh);
    this.stageGroup.position.set(-0.28, 1.42, -1.25);
    this.stageGroup.xb = { manipulation: true };
    this.add(this.stageGroup);

    this.titleText = new xb.UIText({
      text: 'SMART VIDEO XR',
      style: { fontSize: 24, fontWeight: 'bold', color: '#ffffff' },
    });
    this.authorText = new xb.UIText({
      text: '@smartvideo',
      style: { fontSize: 17, color: '#ff4d6d' },
    });
    this.statsText = new xb.UIText({
      text: '0 likes · 0 comments · 0 saved',
      style: { fontSize: 15, color: '#a1a1aa' },
    });

    this.playButton = new xb.UIButton({
      label: 'Play / Pause',
      icon: 'play_arrow',
      style: { flexGrow: 1 },
      onClick: () => this.togglePlay(),
    });
    this.likeButton = new xb.UIButton({
      label: 'Like',
      icon: 'favorite',
      style: { flexGrow: 1 },
      onClick: () => this.callbacks.onToggleLike(),
    });
    this.saveButton = new xb.UIButton({
      label: 'Save',
      icon: 'bookmark',
      style: { flexGrow: 1 },
      onClick: () => this.callbacks.onToggleBookmark(),
    });

    const volumeSlider = new xb.UISlider({
      ariaLabel: 'Spatial video volume',
      min: 0,
      max: 1,
      step: 0.05,
      value: 0.8,
      style: { width: '100%', height: 32 },
      onInput: (val: number) => {
        this.videoElement.volume = val;
        this.videoElement.muted = val === 0;
      },
    });

    this.controlCard = new xb.UICard({
      size: { width: 0.56, height: 'auto' },
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 12,
        padding: 18,
        backgroundColor: '#101016',
        borderRadius: 20,
      },
      children: [
        new xb.UIText({
          text: 'กูกูเก้า้กาโง่ · SMART VIDEO',
          style: { fontSize: 16, fontWeight: 'bold', color: '#ff1e42' },
        }),
        this.titleText,
        this.authorText,
        this.statsText,
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [
            new xb.UIButton({
              label: 'Prev',
              icon: 'arrow_upward',
              style: { flexGrow: 1 },
              onClick: () => this.callbacks.onPrevVideo(),
            }),
            new xb.UIButton({
              label: 'Next',
              icon: 'arrow_downward',
              style: { flexGrow: 1 },
              onClick: () => this.callbacks.onNextVideo(),
            }),
          ],
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [this.playButton, this.likeButton, this.saveButton],
        }),
        new xb.UIText({
          text: 'Volume',
          style: { fontSize: 14, color: '#a1a1aa' },
        }),
        volumeSlider,
        new xb.UIExitButton(),
      ],
    });
    this.controlCard.position.set(0.38, 1.42, -1.18);
    this.controlCard.rotation.y = -0.18;
    this.add(this.controlCard);
  }

  onXRSessionStarted() {
    this.callbacks.onSessionChange(true);
    if (this.videoElement.src) {
      void this.videoElement.play().catch(() => {});
    }
  }

  onSimulatorStarted() {
    this.callbacks.onSessionChange(true);
    if (this.videoElement.src) {
      void this.videoElement.play().catch(() => {});
    }
  }

  onXRSessionEnded() {
    this.callbacks.onSessionChange(false);
    this.videoElement.pause();
  }

  onObjectSelectEnd(event: xb.SelectEvent) {
    if (event.target === this.screenMesh || event.target === this.stageGroup) {
      this.togglePlay();
      event.stopPropagation();
    }
  }

  togglePlay() {
    if (this.videoElement.paused) {
      void this.videoElement.play().catch(() => {});
      this.playButton.label = 'Pause';
      this.playButton.icon = 'pause';
    } else {
      this.videoElement.pause();
      this.playButton.label = 'Play';
      this.playButton.icon = 'play_arrow';
    }
  }

  async syncVideo(
    video: VideoItem | null,
    liked: boolean,
    bookmarked: boolean,
    xrActive: boolean
  ) {
    this.currentLiked = liked;
    this.currentBookmarked = bookmarked;

    if (!video) {
      this.titleText.text = 'ยังไม่มีวิดีโอ';
      this.authorText.text = '@smartvideo';
      this.statsText.text = '';
      return;
    }

    this.titleText.text = video.title;
    this.authorText.text = `@${video.authorUsername} · ${video.authorDisplayName}`;
    this.statsText.text = `${video.likesCount} ถูกใจ · ${video.commentsCount} ความคิดเห็น · ${video.bookmarksCount} บันทึก`;
    this.likeButton.label = this.currentLiked ? 'Liked' : 'Like';
    this.saveButton.label = this.currentBookmarked ? 'Saved' : 'Save';

    if (this.currentVideoId !== video.id) {
      this.currentVideoId = video.id;
      try {
        const playable = await resolvePlayableVideoUrl(video.videoUrl);
        this.videoElement.src = playable;
        if (xrActive) {
          await this.videoElement.play().catch(() => {});
          this.playButton.label = 'Pause';
          this.playButton.icon = 'pause';
        }
      } catch (err) {
        console.warn('Spatial video load error:', err);
      }
    }
  }

  update() {
    if (!this.videoElement.paused && this.videoElement.readyState >= 2) {
      this.videoTexture.needsUpdate = true;
    }
  }

  dispose() {
    this.videoElement.pause();
    this.videoElement.src = '';
    this.videoTexture.dispose();
    this.screenMesh?.geometry.dispose();
    this.screenMesh?.material.dispose();
    this.frameMesh?.geometry.dispose();
    this.frameMesh?.material.dispose();
  }
}
