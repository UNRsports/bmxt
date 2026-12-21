use crate::ir::{effects, DispatchBundle, HostEffect};

pub fn run(_args: &[String]) -> DispatchBundle {
    effects(vec![HostEffect::ClearLog])
}
