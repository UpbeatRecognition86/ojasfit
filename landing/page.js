// The optional stopwatch. It stores nothing: closing the page forgets the time.
;(function () {
  var box = document.getElementById('watch')
  var out = box.querySelector('time'), go = box.querySelector('.btn'), zero = box.querySelector('.reset')
  var from = 0, sum = 0, timer = 0
  function show() {
    var s = Math.floor((sum + (from ? Date.now() - from : 0)) / 1000)
    out.textContent = Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2)
  }
  go.onclick = function () {
    if (from) { sum += Date.now() - from; from = 0; clearInterval(timer) } else { from = Date.now(); timer = setInterval(show, 250) }
    go.textContent = go.getAttribute(from ? 'data-stop' : 'data-more')
    zero.hidden = !!from
    box.classList.add('used')
    show()
  }
  zero.onclick = function () { sum = 0; go.textContent = go.getAttribute('data-go'); zero.hidden = true; box.classList.remove('used'); show(); go.focus() }
  box.hidden = false
})()
