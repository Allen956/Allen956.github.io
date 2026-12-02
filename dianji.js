// 混搭池：文字和 Emoji 放在一起
  const items = ['Hello，乡里别！','Calloo~😋😋😋'];

  document.addEventListener('click', (e) => {
    const el = document.createElement('div');
    el.className = 'click-text';
    
    // 随机抽一个
    const chosen = items[Math.floor(Math.random() * items.length)];
    el.innerText = chosen;

    // 判断是不是 Emoji，加上对应样式
    const isEmoji = chosen.length > 2 || /\p{Emoji}/u.test(chosen);
    if (isEmoji) {
        el.classList.add('is-emoji');
    }

    // 定位并设置随机飘散方向
    el.style.left = e.clientX + 'px';
    el.style.top = e.clientY + 'px';
    el.style.setProperty('--x', (Math.random() - 0.5) * 150 + 'px');
    el.style.setProperty('--y', (Math.random() * -100 - 50) + 'px');

    document.body.appendChild(el);

    // 动画结束就删除
    setTimeout(() => el.remove(), 1500);
});