'use client';

import { useCallback, useRef, useState } from 'react';

export function useImageProcessing() {
  const [processingPhotos, setProcessingPhotos] = useState(false);
  const processingRef = useRef(false);
  const updateProcessing = useCallback((busy: boolean) => {
    processingRef.current = busy;
    setProcessingPhotos(busy);
  }, []);
  return { processingPhotos, processingRef, updateProcessing };
}
