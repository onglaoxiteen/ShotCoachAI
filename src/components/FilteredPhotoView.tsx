import React from 'react';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import Svg, { Defs, FeColorMatrix, Filter, Image as SvgImage } from 'react-native-svg';

interface FilteredPhotoViewProps {
  uri: string;
  width: number;
  height: number;
  colorMatrix: string | null;
  svgRef: React.RefObject<Svg | null>;
}

export const FilteredPhotoView: React.FC<FilteredPhotoViewProps> = ({
  uri,
  width,
  height,
  colorMatrix,
  svgRef,
}) => {
  if (width <= 0 || height <= 0) return null;

  return (
    <Svg ref={svgRef} width={width} height={height}>
      {colorMatrix ? (
        <Defs>
          <Filter id="scColorFilter">
            <FeColorMatrix type="matrix" values={colorMatrix} />
          </Filter>
        </Defs>
      ) : null}
      <SvgImage
        href={{ uri }}
        width={width}
        height={height}
        preserveAspectRatio="none"
        filter={colorMatrix ? 'url(#scColorFilter)' : undefined}
      />
    </Svg>
  );
};

export async function exportFilteredSvgToJpeg(
  svgInstance: Svg | null,
  naturalW: number,
  naturalH: number,
): Promise<string> {
  if (!svgInstance || typeof svgInstance.toDataURL !== 'function') {
    throw new Error('Không thể khởi tạo bộ xuất màu ảnh.');
  }

  const maxSide = 1280;
  const ratio = naturalW > 0 && naturalH > 0 ? naturalW / naturalH : 3 / 4;
  const exportW = ratio >= 1 ? maxSide : Math.round(maxSide * ratio);
  const exportH = ratio >= 1 ? Math.round(maxSide / ratio) : maxSide;

  const base64Png = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Xuất màu ảnh quá thời gian.')), 8000);
    try {
      svgInstance.toDataURL(
        (b64: string) => {
          clearTimeout(timer);
          if (!b64) {
            reject(new Error('Không xuất được dữ liệu ảnh đã chỉnh màu.'));
          } else {
            resolve(b64);
          }
        },
        { width: exportW, height: exportH },
      );
    } catch (err) {
      clearTimeout(timer);
      reject(err);
    }
  });

  const cleanBase64 = base64Png.replace(/^data:image\/\w+;base64,/, '');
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
