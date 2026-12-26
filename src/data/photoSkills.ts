import {
  AestheticStyle,
  AperturePreset,
  AspectRatioOption,
  ContextHint,
  RecommendedLens,
} from '../types';

export interface AspectRatioMeta {
  id: AspectRatioOption;
  label: string;
  /** Portrait display ratio width / height */
  ratio: number;
  useCase: string;
}

export const ASPECT_RATIO_OPTIONS: AspectRatioMeta[] = [
  { id: '3:4', label: '3:4', ratio: 3 / 4, useCase: 'Chuẩn iPhone, tối ưu cảm biến' },
  { id: '1:1', label: '1:1', ratio: 1, useCase: 'Vuông gọn, hợp Instagram / avatar' },
  { id: '9:16', label: '9:16', ratio: 9 / 16, useCase: 'Full màn Story / Reels / TikTok' },
  { id: '16:9', label: '16:9', ratio: 16 / 9, useCase: 'Khung ngang điện ảnh / du lịch' },
];

export function getAspectRatioMeta(id: AspectRatioOption): AspectRatioMeta {
  return ASPECT_RATIO_OPTIONS.find((item) => item.id === id) ?? ASPECT_RATIO_OPTIONS[0];
}

export interface ApertureMeta {
  id: AperturePreset;
  label: string;
  fStop: number | null;
  blurLabel: string;
  tip: string;
}

export const APERTURE_OPTIONS: ApertureMeta[] = [
  {
    id: 'off',
    label: 'Tắt',
    fStop: null,
    blurLabel: 'Rõ toàn cảnh',
    tip: 'Giữ nét tự nhiên từ trước ra sau.',
  },
  {
    id: 'f1.4',
    label: 'f/1.4',
    fStop: 1.4,
    blurLabel: 'Xóa phông mạnh',
    tip: 'Hợp chân dung / ly nước khi đứng gần (0.5–1.2m).',
  },
  {
    id: 'f2.0',
    label: 'f/2.0',
    fStop: 2.0,
    blurLabel: 'Xóa phông mịn',
    tip: 'Cân bằng giữa nét mặt và nền mờ dịu mắt.',
  },
  {
    id: 'f2.8',
    label: 'f/2.8',
    fStop: 2.8,
    blurLabel: 'Xóa phông vừa',
    tip: 'Tự nhiên cho ảnh cafe, bạn bè và đồ ăn.',
  },
  {
    id: 'f4.0',
    label: 'f/4.0',
    fStop: 4.0,
    blurLabel: 'Mờ nền nhẹ',
    tip: 'Vẫn thấy rõ bối cảnh quán/điểm du lịch phía sau.',
  },
  {
    id: 'f8.0',
    label: 'f/8.0',
    fStop: 8.0,
    blurLabel: 'Nét sâu',
    tip: 'Tốt nhất cho phong cảnh, kiến trúc và ảnh nhóm đông.',
  },
];

export function getApertureMeta(id: AperturePreset): ApertureMeta {
  return APERTURE_OPTIONS.find((item) => item.id === id) ?? APERTURE_OPTIONS[0];
}

export interface AestheticStyleMeta {
  id: AestheticStyle;
  label: string;
  shortDesc: string;
}

export const AESTHETIC_STYLES: AestheticStyleMeta[] = [
  { id: 'natural', label: 'Tự nhiên', shortDesc: 'Cân bằng, sáng trong, chân thực' },
  { id: 'minimal_korean', label: 'Tối giản Hàn', shortDesc: 'Thoáng sạch, ít chi tiết thừa' },
  { id: 'warm_film', label: 'Ấm áp Film', shortDesc: 'Giàu cảm xúc, bóng dịu, đời thường' },
  { id: 'vivid_travel', label: 'Du lịch nổi bật', shortDesc: 'Bố cục rộng, nhấn cảnh & điểm check-in' },
];

export interface PhotoSkillPlaybook {
  id: ContextHint;
  title: string;
  shortTip: string;
  recommendedRatio: AspectRatioOption;
  recommendedAperture: AperturePreset;
  recommendedLens: RecommendedLens;
  rules: string[];
  avoid: string;
}

export const PHOTO_SKILL_PLAYBOOKS: Record<ContextHint, PhotoSkillPlaybook> = {
  auto: {
    id: 'auto',
    title: 'Nguyên tắc chụp đẹp nhanh',
    shortTip: 'Dọn rìa rối trước khi bấm — đặt chủ thể ở 1/3',
    recommendedRatio: '3:4',
    recommendedAperture: 'f2.8',
    recommendedLens: '1x',
    rules: [
      'Đứng cách chủ thể vừa đủ, xoay máy thẳng theo thước cân bằng ngang.',
      'Quét nhanh 4 góc khung để loại đồ thừa, dây điện hoặc rác ở rìa.',
      'Ưu tiên ánh sáng mềm từ cửa sổ/bóng râm chiếu xéo 45° lên chủ thể.',
    ],
    avoid: 'Tránh chụp ngược nắng gắt không bù sáng hoặc cắt sát đỉnh đầu.',
  },
  portrait: {
    id: 'portrait',
    title: 'Chân dung / Bán thân',
    shortTip: 'Dùng 2x ngang mắt, hướng mặt về nguồn sáng mềm',
    recommendedRatio: '3:4',
    recommendedAperture: 'f2.0',
    recommendedLens: '2x',
    rules: [
      'Bật lens 2x (hoặc bước lùi lại zoom nhẹ) để khuôn mặt thon gọn tự nhiên.',
      'Giữ mắt ở đường 1/3 trên, chừa khoảng thở nhẹ trên đỉnh đầu.',
      'Nghiêng vai 30–45° và kéo cằm nhẹ về trước thay vì nhìn trực diện cứng.',
    ],
    avoid: 'Tránh để cột, cạnh bàn hoặc móc treo "mọc" ngay sau đầu.',
  },
  full_body: {
    id: 'full_body',
    title: 'Toàn thân / Kéo dáng',
    shortTip: 'Hạ máy ngang hông, chừa trống 1/3 phía trên đầu',
    recommendedRatio: '9:16',
    recommendedAperture: 'f4.0',
    recommendedLens: '1x',
    rules: [
      'Hạ điện thoại ngang hông/ngực và hơi ngửa nhẹ 8–12° để kéo dài chân.',
      'Đặt bàn chân gần sát mép dưới (cách khoảng 5–10% khung), không cắt cổ chân.',
      'Nhắc mẫu bước 1 chân lên trước chéo 45° để dáng thanh thoát.',
    ],
    avoid: 'Tránh chụp từ trên cao chúi xuống vì sẽ làm người bị lùn đi.',
  },
  group: {
    id: 'group',
    title: 'Cặp đôi / Nhóm người',
    shortTip: 'Xếp so le tam giác, giữ nét sâu f/4–f/8',
    recommendedRatio: '3:4',
    recommendedAperture: 'f8.0',
    recommendedLens: '1x',
    rules: [
      'Xếp người theo tầng cao–thấp (ngồi trước, đứng sau) tránh thành 1 hàng ngang cứng.',
      'Để ánh sáng đều lên tất cả khuôn mặt, không đứng nửa sáng nửa tối.',
      'Chụp liền 2–3 tấm để tránh trường hợp một người chớp mắt.',
    ],
    avoid: 'Tránh dùng khẩu độ mở quá lớn (f/1.4) làm mờ người đứng sau.',
  },
  landscape: {
    id: 'landscape',
    title: 'Phong cảnh / Du lịch',
    shortTip: 'Giữ chân trời thẳng ở 1/3 trên hoặc 1/3 dưới',
    recommendedRatio: '16:9',
    recommendedAperture: 'f8.0',
    recommendedLens: '0.5x',
    rules: [
      'Đưa đường chân trời lệch hẳn lên 1/3 trên (nhấn đất/phố) hoặc 1/3 dưới (nhấn trời).',
      'Thêm 1 yếu tố tiền cảnh (nhánh cây, lan can, bóng người nhỏ) để tạo chiều sâu.',
      'Tận dụng đường dẫn như con đường, bờ tường, hành lang dẫn mắt vào chủ thể.',
    ],
    avoid: 'Tránh nghiêng máy làm nhà cửa đổ và bầu trời bị cháy trắng.',
  },
  object_food: {
    id: 'object_food',
    title: 'Đồ ăn / Đồ uống / Sản phẩm',
    shortTip: 'Chếch 35–45° hoặc 90° flat-lay, nền sạch tối giản',
    recommendedRatio: '3:4',
    recommendedAperture: 'f2.8',
    recommendedLens: '1x',
    rules: [
      'Dọn sạch vật lộn xộn phía sau (quần áo, giấy ăn, dây sạc) trước khi bấm máy.',
      'Góc chếch 35–45° cho ly/bình/món có chiều cao; góc 90° thẳng từ trên cho bàn nhiều món.',
      'Kéo nhẹ mặt trời EV (-0.3 đến -0.5) nếu vùng trắng bị chói đèn.',
    ],
    avoid: 'Tránh flash trực diện và tránh hậu cảnh bừa bộn nhiều màu rối mắt.',
  },
};

export function getPhotoSkill(contextHint: ContextHint): PhotoSkillPlaybook {
  return PHOTO_SKILL_PLAYBOOKS[contextHint] ?? PHOTO_SKILL_PLAYBOOKS.auto;
}
