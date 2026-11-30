import { useCallback, useState } from 'react';
import type { UsbHardwareInfo } from '../types/flashmaster';

const EMPTY_USB: UsbHardwareInfo = {
  vid: '',
  pid: '',
  manufacturer: '',
  product: '',
  serialNumber: '',
  usbVersion: '',
  controllerId: '',
  firmwareRevision: '',
  source: 'none',
};

function formatHexId(num: number): string {
  return `0x${num.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function useWebUSB() {
  const [usbInfo, setUsbInfo] = useState<UsbHardwareInfo>(EMPTY_USB);
  const [usbError, setUsbError] = useState<string | null>(null);

  const isSupported = typeof navigator !== 'undefined' && 'usb' in navigator && !!navigator.usb;

  const requestUsbDevice = useCallback(async () => {
    setUsbError(null);
    if (!navigator.usb) {
      setUsbError('متصفحك الحالي لا يدعم WebUSB API. استخدم Chrome أو Edge على الكمبيوتر أو فعّل المساعد المحلي.');
      return null;
    }
    try {
      const device = await navigator.usb.requestDevice({ filters: [] });
      const info: UsbHardwareInfo = {
        vid: formatHexId(device.vendorId),
        pid: formatHexId(device.productId),
        manufacturer: device.manufacturerName || 'غير متاح من شريحة الهاردوير',
        product: device.productName || 'جهاز USB',
        serialNumber: device.serialNumber || 'غير متاح من شريحة الهاردوير',
        usbVersion: `USB ${device.usbVersionMajor}.${device.usbVersionMinor}`,
        controllerId: `VID_${device.vendorId.toString(16).toUpperCase().padStart(4, '0')}&PID_${device.productId.toString(16).toUpperCase().padStart(4, '0')}`,
        firmwareRevision: `${device.deviceClass}.${device.deviceSubclass}.${device.deviceProtocol}`,
        source: 'webusb',
      };
      setUsbInfo(info);
      return info;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        return null; // User cancelled picker
      }
      setUsbError(
        err instanceof Error
          ? `تعذر قراءة جهاز USB مباشرة (${err.message}). في ويندوز قد يتطلب هذا تشغيل المساعد المحلي.`
          : 'تعذر الوصول إلى جهاز USB.'
      );
      return null;
    }
  }, []);

  const setManualUsbInfo = useCallback((partial: Partial<UsbHardwareInfo>) => {
    setUsbInfo((prev) => ({
      ...prev,
      ...partial,
      source: 'manual',
    }));
  }, []);

  return {
    usbInfo,
    usbError,
    isWebUsbSupported: isSupported,
    requestUsbDevice,
    setManualUsbInfo,
  };
}
