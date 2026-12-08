import type { VideoItem } from './types';

export const APP_NAME = 'กูกูเก้า้กาโง่';
export const BRAND_LOGO_TEXT = 'SMART VIDEO';
export const BOOTSTRAP_ADMIN_EMAIL = 't23917293@gmail.com';

export const THEME_COLORS = {
  bgObsidian: '#070709',
  bgSurface: '#121217',
  bgCard: '#191922',
  crimsonPrimary: '#ff1e42',
  crimsonDeep: '#be123c',
  textPrimary: '#ffffff',
  textMuted: '#a1a1aa',
} as const;

export const REPORT_REASONS = [
  'เนื้อหาไม่เหมาะสมหรือรุนแรง',
  'สแปมหรือหลอกลวง',
  'ละเมิดลิขสิทธิ์',
  'คุกคามหรือกลั่นแกล้ง',
  'ข้อมูลเท็จ',
] as const;

export const STARTER_VIDEO_TEMPLATES: Array<
  Omit<
    VideoItem,
    | 'id'
    | 'authorId'
    | 'authorUsername'
    | 'authorDisplayName'
    | 'authorAvatarUrl'
    | 'likesCount'
    | 'commentsCount'
    | 'bookmarksCount'
    | 'viewsCount'
    | 'status'
    | 'createdAt'
    | 'updatedAt'
  >
> = [
  {
    title: 'Neon Cyberpunk Drift — SMART VIDEO Showcase',
    description: 'เอฟเฟกต์แสงนีออนสีแดงดำสุดล้ำบนโลก Spatial XR #SmartVideo #กูกูเก้า้กาโง่',
    hashtags: ['SmartVideo', 'Cyberpunk', 'SpatialXR'],
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    thumbnailUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/ForBiggerBlazes.jpg',
    storageProvider: 'custom_cdn',
    durationSec: 15,
  },
  {
    title: 'Midnight Velocity — 4K Motion Reel',
    description: 'เทสสตรีมวิดีโอแนวตั้งความคมชัดสูง รูดขึ้นลงลื่นไหลไม่มีสะดุด',
    hashtags: ['ForYou', 'Action', 'HD'],
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
    thumbnailUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/ForBiggerEscapes.jpg',
    storageProvider: 'custom_cdn',
    durationSec: 15,
  },
  {
    title: 'Crimson Stage — Creator Spotlight',
    description: 'รวมไฮไลท์ครีเอเตอร์สายครีเอทีฟ ตัดต่อไว จังหวะสนุก',
    hashtags: ['Creator', 'SmartVideo', 'Trending'],
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4',
    thumbnailUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/ForBiggerJoy.jpg',
    storageProvider: 'custom_cdn',
    durationSec: 15,
  },
  {
    title: 'Future Soundwave — XR Spatial Mix',
    description: 'ลองเปิดโหมด WebXR เพื่อรับชมจอลอยสามมิติในพื้นที่ของคุณ!',
    hashtags: ['WebXR', 'Music', 'Spatial'],
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4',
    thumbnailUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/ForBiggerMeltdowns.jpg',
    storageProvider: 'custom_cdn',
    durationSec: 15,
  },
];
