self.onmessage=event=>self.postMessage({id:event.data.id,echo:true});
