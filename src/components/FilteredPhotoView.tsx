import React, { useMemo } from 'react';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import Svg, { Defs, FeColorMatrix, Filter, Image as SvgImage } from 'react-native-svg';

interface FilteredPhotoViewProps {
  uri: string;
  width: number;
  height: number;
  colorMatrix: string | null;
  svgRef?: React.RefObject<Svg | null>;
}

function hashMatrix(str: string): string {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
}

export const FilteredPhotoView: React.FC<FilteredPhotoViewProps> = ({
  uri,
  width,
  height,
  colorMatrix,
  svgRef,
}) => {
  const filterId = useMemo(
    () => (colorMatrix ? `scFilter_${hashMatrix(colorMatrix)}` : 'scFilter_none'),
    [colorMatrix],
  );

  if (width <= 0 || height <= 0) return null;

  // Keying Svg by filterId forces react-native-svg on iOS to re-apply FeColorMatrix immediately
  // whenever switching directly from one filter to another without resetting to Original first.
  // Explicit viewBox + userSpaceOnUse filterUnits ensures iOS RNSVGFilter's CIBlendWithMask
  // never clips or renders transparent/blank during toDataURL export.
  return (
    <Svg
      key={filterId}
      ref={svgRef}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
    >
      {colorMatrix ? (
        <Defs>
          <Filter
            id={filterId}
            x={0}
            y={0}
            width={width}
            height={height}
            filterUnits="userSpaceOnUse"
            primitiveUnits="userSpaceOnUse"
          >
            <FeColorMatrix
              x={0}
              y={0}
              width={width}
              height={height}
              type="matrix"
              values={colorMatrix}
            />
          </Filter>
        </Defs>
      ) : null}
      <SvgImage
        href={{ uri }}
        x={0}
        y={0}
        width={width}
        height={height}
        preserveAspectRatio="xMidYMid slice"
        filter={colorMatrix ? `url(#${filterId})` : undefined}
      />
    </Svg>
  );
};

export async function exportFilteredSvgToJpeg(
  svgInstance: Svg | null,
  _naturalW: number,
  _naturalH: number,
): Promise<string> {
  if (!svgInstance || typeof svgInstance.toDataURL !== 'function') {
    throw new Error('Không thể khởi tạo bộ xuất màu ảnh.');
  }

  // Wait 2 frames so any newly switched filterId / FeColorMatrix finishes mounting on iOS
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

  // Do NOT pass mismatched { width, height } options to toDataURL on iOS:
  // RNSVGSvgView already renders at native Retina scale (3x on iPhone => ~1080x1440px),
  // and keeping bounds identical to preview prevents RNSVGFilter from returning a blank white mask.
  const base64Png = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Xuất màu ảnh quá thời gian.')), 8000);
    try {
      svgInstance.toDataURL((b64: string) => {
        clearTimeout(timer);
        if (!b64) {
          reject(new Error('Không xuất được dữ liệu ảnh đã chỉnh màu.'));
        } else {
          resolve(b64);
        }
      });
    } catch (err) {
      clearTimeout(timer);
      reject(err);
    }
  });

  const cleanBase64 = base64Png.replace(/^data:image\/\w+;base64,/, '');
  // Guard against accidental blank/transparent PNG exports (which flatten to solid white JPEG)
  if (cleanBase64.length < 24000) {
    throw new Error('Ảnh xuất ra bị trống — hãy thử chạm lại bộ lọc rồi lưu.');
  }

  const tmpPng = new File(Paths.cache, `sc_filter_${Date.now()}.png`);
  await tmpPng.write(cleanBase64, { encoding: 'base64' });

  try {
    const rendered = await ImageManipulator.manipulate(tmpPng.uri).renderAsync();
    const saved = await rendered.saveAsync({
      format: SaveFormat.JPEG,
      compress: 0.92,
    });
    return saved.uri;
  } finally {
    try {
      if (tmpPng.exists) tmpPng.delete();
    } catch {
      // Ignore cache cleanup errors
    }
  }
}
