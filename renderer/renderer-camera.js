/**
 * renderer/renderer-camera.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Webcam capture sub-system for the Intake tab.
 *
 * LOAD ORDER: After renderer-state.js and renderer-utils.js.
 *
 * Functions (globals)
 * -------------------
 *   initCamera()            Enumerate video devices and populate the camera select.
 *   startStream(deviceId)   Start the webcam stream for a given device ID.
 *   stopCamera()            Stop the active webcam stream and reset the UI.
 *
 * Event Listeners (attached at load time)
 * ----------------------------------------
 *   cameraSelect → change   Switch to the newly selected camera.
 *   btnStartCamera → click  Toggle camera on/off.
 *   btnCapture → click      Capture a still frame and add it to the queue.
 */

'use strict';

// ===========================================================================
// initCamera
// ===========================================================================

/**
 * Enumerate available video input devices and populate the camera <select>.
 * Restores the previously preferred camera from localStorage if it is still
 * available. Does nothing if the stream is already running.
 */
async function initCamera() {
  if (activeCameraStream) return; // already running

  try {
    const devices      = await navigator.mediaDevices.enumerateDevices();
    const videoDevices = devices.filter(d => d.kind === 'videoinput');

    if (!cameraSelect) return;
    cameraSelect.innerHTML = '';

    if (videoDevices.length === 0) {
      cameraSelect.innerHTML = '<option value="">No cameras detected</option>';
      return;
    }

    videoDevices.forEach(device => {
      const option   = document.createElement('option');
      option.value   = device.deviceId;
      option.text    = device.label || `Camera ${cameraSelect.length + 1}`;
      cameraSelect.appendChild(option);
    });

    // Restore last-used camera preference
    const savedDeviceId = localStorage.getItem('preferredCameraId');
    const savedExists   = savedDeviceId && videoDevices.some(d => d.deviceId === savedDeviceId);
    cameraSelect.value  = savedExists ? savedDeviceId : videoDevices[0].deviceId;

  } catch (err) {
    console.error('[Camera] Init error:', err);
  }
}

// ===========================================================================
// startStream
// ===========================================================================

/**
 * Request access to the specified camera and attach the stream to the
 * <video> element. Stops any existing stream first.
 *
 * @param {string} deviceId - MediaDevices deviceId to use
 */
async function startStream(deviceId) {
  stopCamera();

  const constraints = {
    video: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      width:  { ideal: 1920 },
      height: { ideal: 1080 }
    }
  };

  try {
    const stream       = await navigator.mediaDevices.getUserMedia(constraints);
    activeCameraStream = stream;

    cameraStream.srcObject = stream;
    cameraStream.classList.remove('hide');
    cameraPlaceholder.classList.add('hide');
    btnCapture.removeAttribute('disabled');
    if (btnStartCamera) btnStartCamera.innerText = 'Stop Camera';

  } catch (err) {
    // Camera access denied or device unavailable
    cameraStream.classList.add('hide');
    cameraPlaceholder.classList.remove('hide');
    btnCapture.setAttribute('disabled', 'true');
  }
}

// ===========================================================================
// stopCamera
// ===========================================================================

/**
 * Stop all tracks of the active stream and reset the camera UI to its
 * placeholder state.
 */
function stopCamera() {
  if (!activeCameraStream) return;

  activeCameraStream.getTracks().forEach(track => track.stop());
  activeCameraStream = null;

  if (cameraStream)      cameraStream.srcObject = null;
  if (btnStartCamera)    btnStartCamera.innerText = 'Start Camera';

  cameraStream.classList.add('hide');
  cameraPlaceholder.classList.remove('hide');
  if (btnCapture) btnCapture.setAttribute('disabled', 'true');
}

// ===========================================================================
// Event Listeners
// ===========================================================================

// Camera device selector — switch stream when the user picks a different camera
if (cameraSelect) {
  cameraSelect.addEventListener('change', () => {
    if (cameraSelect.value) {
      localStorage.setItem('preferredCameraId', cameraSelect.value);
      if (activeCameraStream) startStream(cameraSelect.value);
    }
  });
}

// Start / Stop button toggle
if (btnStartCamera) {
  btnStartCamera.addEventListener('click', () => {
    if (activeCameraStream) {
      stopCamera();
    } else if (cameraSelect && cameraSelect.value) {
      startStream(cameraSelect.value);
    }
  });
}

// Capture button — draw the current video frame to a canvas, upload the JPEG
if (btnCapture) {
  btnCapture.addEventListener('click', async () => {
    if (!activeCameraStream) return;

    const canvas  = document.createElement('canvas');
    canvas.width  = cameraStream.videoWidth;
    canvas.height = cameraStream.videoHeight;
    canvas.getContext('2d').drawImage(cameraStream, 0, 0, canvas.width, canvas.height);

    // Save the captured JPEG to the unprocessed_images folder via main process
    const base64Data = canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
    const fileObj    = await window.api.saveCapturedImage(base64Data);

    queue.push(fileObj);
    updateQueueUI();
  });
}
