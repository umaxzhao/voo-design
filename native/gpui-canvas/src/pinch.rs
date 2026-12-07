use async_channel::{Receiver, unbounded};
use block2::RcBlock;
use gpui::Window;
use objc2::{rc::Retained, runtime::AnyObject};
use objc2_app_kit::{NSEvent, NSEventMask, NSView};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::ptr::NonNull;

pub struct Monitor(Retained<AnyObject>);

pub struct Magnification {
    pub factor: f32,
    pub x: f32,
    pub y: f32,
}

impl Drop for Monitor {
    fn drop(&mut self) {
        // AppKit provided this token specifically for removing this local monitor.
        unsafe { NSEvent::removeMonitor(&self.0) };
    }
}

// GPUI 0.2.2 delivers scroll events on macOS but does not expose NSEventTypeMagnify.
pub fn install(window: &Window) -> Option<(Monitor, Receiver<Magnification>)> {
    let RawWindowHandle::AppKit(handle) = HasWindowHandle::window_handle(window).ok()?.as_raw()
    else {
        return None;
    };
    // GPUI owns the NSView for the lifetime of this window. Read its window ID on the UI thread.
    let view = unsafe { handle.ns_view.cast::<NSView>().as_ref() };
    let window_number = view.window()?.windowNumber();
    let main = objc2::MainThreadMarker::new()?;
    let (send, recv) = unbounded();
    let block = RcBlock::new(move |ptr: NonNull<NSEvent>| {
        // A local AppKit monitor borrows the NSEvent for the duration of its callback.
        let event = unsafe { ptr.as_ref() };
        if event.windowNumber() == window_number
            && let Some(content) = event.window(main).and_then(|window| window.contentView())
        {
            let location = event.locationInWindow();
            let x = location.x as f32;
            let y = (content.bounds().size.height - location.y) as f32;
            if send
                .try_send(Magnification {
                    factor: 1.0 + event.magnification() as f32,
                    x,
                    y,
                })
                .is_ok()
            {
                return std::ptr::null_mut();
            }
        }
        ptr.as_ptr()
    });
    let token = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::Magnify, &block)
    }?;
    Some((Monitor(token), recv))
}
